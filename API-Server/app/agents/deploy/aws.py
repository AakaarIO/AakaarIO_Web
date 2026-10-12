# app/agents/deploy/aws.py
# Agent 5 — the AWS driver. Each method is one idempotent step: re-running a
# step that already happened finds the existing resource instead of failing,
# so a crashed deploy is resumed by simply running it again.
#
# Shared infrastructure (VPC, ECS cluster, ALB + wildcard ACM cert, Route 53
# wildcard record, CodeBuild project, source bucket, IAM roles, shared Aurora)
# is created once by infra/aws/terraform and handed to this module via env.
#
# Per-app resources created here:
#   ECR repo · image (built by CodeBuild) · Secrets Manager secret · database
#   ECS task definition + service · ALB target group + host-header rule

import json
import logging
import os
import re
import secrets
import time
from dataclasses import dataclass, field
from typing import Any, Callable, Optional

log = logging.getLogger("aakaario.deploy.aws")

# A listener holds at most 100 rules by default (quota L-7E6692B2). Listeners
# are sharded: a new app goes to the first listener with room.
RULES_PER_LISTENER = 95


def _env(name: str, default: str = "") -> str:
    return (os.getenv(name) or default).strip()


def _env_list(name: str) -> list[str]:
    return [v.strip() for v in _env(name).split(",") if v.strip()]


@dataclass
class DeployConfig:
    region: str = ""
    source_bucket: str = ""
    codebuild_project: str = ""
    ecr_prefix: str = "aakaario-apps"
    cluster: str = ""
    subnets: list[str] = field(default_factory=list)
    security_groups: list[str] = field(default_factory=list)
    vpc_id: str = ""
    listener_arns: list[str] = field(default_factory=list)
    apps_domain: str = ""
    hosted_zone_id: str = ""        # per-app DNS when apps span several ALB shards
    execution_role_arn: str = ""
    task_role_arn: str = ""
    log_group: str = "/aakaario/apps"
    db_admin_url: str = ""          # shared Aurora admin URL (postgresql://...)
    db_host_url: str = ""           # host:port/apps reached from the tasks
    task_cpu: str = "256"
    task_memory: str = "512"
    build_timeout_seconds: int = 1200
    stable_timeout_seconds: int = 900

    @classmethod
    def from_env(cls) -> "DeployConfig":
        return cls(
            region=_env("DEPLOY_AWS_REGION", _env("AWS_REGION")),
            source_bucket=_env("DEPLOY_SOURCE_BUCKET"),
            codebuild_project=_env("DEPLOY_CODEBUILD_PROJECT"),
            ecr_prefix=_env("DEPLOY_ECR_PREFIX", "aakaario-apps"),
            cluster=_env("DEPLOY_ECS_CLUSTER"),
            subnets=_env_list("DEPLOY_SUBNETS"),
            security_groups=_env_list("DEPLOY_SECURITY_GROUPS"),
            vpc_id=_env("DEPLOY_VPC_ID"),
            listener_arns=_env_list("DEPLOY_ALB_LISTENER_ARNS"),
            apps_domain=_env("DEPLOY_APPS_DOMAIN"),
            hosted_zone_id=_env("DEPLOY_HOSTED_ZONE_ID"),
            execution_role_arn=_env("DEPLOY_EXECUTION_ROLE_ARN"),
            task_role_arn=_env("DEPLOY_TASK_ROLE_ARN"),
            log_group=_env("DEPLOY_LOG_GROUP", "/aakaario/apps"),
            db_admin_url=_env("DEPLOY_DB_ADMIN_URL"),
            db_host_url=_env("DEPLOY_DB_HOST"),
            task_cpu=_env("DEPLOY_TASK_CPU", "256"),
            task_memory=_env("DEPLOY_TASK_MEMORY", "512"),
        )

    def missing(self) -> list[str]:
        required = {
            "DEPLOY_AWS_REGION": self.region, "DEPLOY_SOURCE_BUCKET": self.source_bucket,
            "DEPLOY_CODEBUILD_PROJECT": self.codebuild_project, "DEPLOY_ECS_CLUSTER": self.cluster,
            "DEPLOY_SUBNETS": self.subnets, "DEPLOY_SECURITY_GROUPS": self.security_groups,
            "DEPLOY_VPC_ID": self.vpc_id, "DEPLOY_ALB_LISTENER_ARNS": self.listener_arns,
            "DEPLOY_APPS_DOMAIN": self.apps_domain, "DEPLOY_EXECUTION_ROLE_ARN": self.execution_role_arn,
        }
        return [k for k, v in required.items() if not v]


class DeployStepError(RuntimeError):
    """A step failed in a way the user should hear about (message is user-safe)."""


class AwsDeployer:
    def __init__(self, cfg: DeployConfig, *, session: Any = None,
                 sleep: Callable[[float], None] = time.sleep, poll_seconds: float = 10.0):
        import boto3

        self.cfg = cfg
        self._session = session or boto3.session.Session(region_name=cfg.region)
        self._sleep = sleep
        self._poll = poll_seconds
        self._clients: dict[str, Any] = {}

    def client(self, name: str):
        if name not in self._clients:
            self._clients[name] = self._session.client(name, region_name=self.cfg.region)
        return self._clients[name]

    # ── 1. source ───────────────────────────────────────────────────────────
    def upload_source(self, slug: str, sha256: str, data: bytes) -> str:
        key = f"sources/{slug}/{sha256}.zip"
        self.client("s3").put_object(Bucket=self.cfg.source_bucket, Key=key, Body=data,
                                     ServerSideEncryption="AES256", ContentType="application/zip")
        return key

    # ── 2. image ────────────────────────────────────────────────────────────
    def ensure_repository(self, slug: str) -> str:
        ecr = self.client("ecr")
        name = f"{self.cfg.ecr_prefix}/{slug}"
        try:
            repo = ecr.create_repository(
                repositoryName=name,
                imageTagMutability="IMMUTABLE",
                imageScanningConfiguration={"scanOnPush": True},
                encryptionConfiguration={"encryptionType": "AES256"},
            )["repository"]
        except ecr.exceptions.RepositoryAlreadyExistsException:
            repo = ecr.describe_repositories(repositoryNames=[name])["repositories"][0]
        # Keep the last 10 images per app; older ones only cost money.
        try:
            ecr.put_lifecycle_policy(repositoryName=name, lifecyclePolicyText=json.dumps({"rules": [{
                "rulePriority": 1, "description": "keep last 10",
                "selection": {"tagStatus": "any", "countType": "imageCountMoreThan", "countNumber": 10},
                "action": {"type": "expire"}}]}))
        except Exception as e:  # noqa: BLE001 - cost hygiene, not correctness
            log.info("lifecycle policy not applied to %s: %s", name, e)
        return repo["repositoryUri"]

    def build_image(self, repo_uri: str, tag: str, source_key: str) -> str:
        cb = self.client("codebuild")
        build = cb.start_build(
            projectName=self.cfg.codebuild_project,
            sourceTypeOverride="S3",
            sourceLocationOverride=f"{self.cfg.source_bucket}/{source_key}",
            buildspecOverride="buildspec.yml",
            environmentVariablesOverride=[
                {"name": "IMAGE_REPO_URI", "value": repo_uri, "type": "PLAINTEXT"},
                {"name": "IMAGE_TAG", "value": tag, "type": "PLAINTEXT"},
            ],
        )["build"]
        build_id = build["id"]
        deadline = time.monotonic() + self.cfg.build_timeout_seconds
        while True:
            status = cb.batch_get_builds(ids=[build_id])["builds"][0].get("buildStatus", "IN_PROGRESS")
            if status == "SUCCEEDED":
                return f"{repo_uri}:{tag}"
            if status in ("FAILED", "FAULT", "STOPPED", "TIMED_OUT"):
                raise DeployStepError(f"The image build {status.lower()}. Check the build logs for your app.")
            if time.monotonic() > deadline:
                cb.stop_build(id=build_id)
                raise DeployStepError("The image build took too long and was stopped.")
            self._sleep(self._poll)

    # ── 3. configuration ────────────────────────────────────────────────────
    def ensure_database(self, slug: str) -> Optional[str]:
        """A database + login on the shared Aurora cluster. Returns DATABASE_URL."""
        if not self.cfg.db_admin_url or not self.cfg.db_host_url:
            return None
        import psycopg
        from psycopg import sql

        name = "app_" + re.sub(r"[^a-z0-9_]", "_", slug.lower())[:50]
        password = secrets.token_urlsafe(24)
        admin = self.cfg.db_admin_url.replace("postgresql+psycopg://", "postgresql://")
        with psycopg.connect(admin, autocommit=True) as conn:
            exists = conn.execute("SELECT 1 FROM pg_roles WHERE rolname = %s", (name,)).fetchone()
            if exists:
                conn.execute(sql.SQL("ALTER ROLE {} WITH LOGIN PASSWORD {}").format(
                    sql.Identifier(name), sql.Literal(password)))
            else:
                conn.execute(sql.SQL("CREATE ROLE {} WITH LOGIN PASSWORD {} CONNECTION LIMIT 20").format(
                    sql.Identifier(name), sql.Literal(password)))
            if not conn.execute("SELECT 1 FROM pg_database WHERE datname = %s", (name,)).fetchone():
                conn.execute(sql.SQL("CREATE DATABASE {} OWNER {}").format(
                    sql.Identifier(name), sql.Identifier(name)))
            # Tenants must not see each other's databases.
            conn.execute(sql.SQL("REVOKE CONNECT ON DATABASE {} FROM PUBLIC").format(sql.Identifier(name)))
        return f"postgresql://{name}:{password}@{self.cfg.db_host_url}/{name}?sslmode=require"

    def ensure_secret(self, slug: str, values: dict[str, str]) -> str:
        sm = self.client("secretsmanager")
        name = f"aakaario/apps/{slug}"
        try:
            existing = json.loads(sm.get_secret_value(SecretId=name)["SecretString"])
            # Keep generated secrets (JWT_SECRET, DB URL) stable across redeploys.
            merged = {**values, **{k: v for k, v in existing.items() if k in ("JWT_SECRET",)}}
            if "DATABASE_URL" in existing and "DATABASE_URL" not in values:
                merged["DATABASE_URL"] = existing["DATABASE_URL"]
            sm.put_secret_value(SecretId=name, SecretString=json.dumps(merged))
            return sm.describe_secret(SecretId=name)["ARN"]
        except sm.exceptions.ResourceNotFoundException:
            return sm.create_secret(Name=name, SecretString=json.dumps(values),
                                    Tags=[{"Key": "aakaario:app", "Value": slug}])["ARN"]

    # ── 4. compute ──────────────────────────────────────────────────────────
    def register_task(self, slug: str, image: str, secret_arn: str, secret_keys: list[str],
                      public_url: str) -> str:
        logs = self.client("logs")
        try:
            logs.create_log_group(logGroupName=self.cfg.log_group)
            logs.put_retention_policy(logGroupName=self.cfg.log_group, retentionInDays=30)
        except logs.exceptions.ResourceAlreadyExistsException:
            pass
        td = self.client("ecs").register_task_definition(
            family=f"app-{slug}",
            networkMode="awsvpc",
            requiresCompatibilities=["FARGATE"],
            cpu=self.cfg.task_cpu,
            memory=self.cfg.task_memory,
            executionRoleArn=self.cfg.execution_role_arn,
            **({"taskRoleArn": self.cfg.task_role_arn} if self.cfg.task_role_arn else {}),
            runtimePlatform={"cpuArchitecture": "X86_64", "operatingSystemFamily": "LINUX"},
            containerDefinitions=[{
                "name": "app",
                "image": image,
                "essential": True,
                "portMappings": [{"containerPort": 3000, "protocol": "tcp"}],
                "environment": [
                    {"name": "NODE_ENV", "value": "production"},
                    {"name": "PORT", "value": "3000"},
                    {"name": "API_PORT", "value": "4000"},
                    {"name": "NEXT_PUBLIC_APP_URL", "value": public_url},
                ],
                "secrets": [{"name": k, "valueFrom": f"{secret_arn}:{k}::"} for k in secret_keys],
                "logConfiguration": {"logDriver": "awslogs", "options": {
                    "awslogs-group": self.cfg.log_group, "awslogs-region": self.cfg.region,
                    "awslogs-stream-prefix": slug}},
                "linuxParameters": {"initProcessEnabled": True},
            }],
            tags=[{"key": "aakaario:app", "value": slug}],
        )["taskDefinition"]
        return td["taskDefinitionArn"]

    def ensure_target_group(self, slug: str) -> str:
        elb = self.client("elbv2")
        name = f"app-{slug}"[:32].rstrip("-")
        try:
            return elb.describe_target_groups(Names=[name])["TargetGroups"][0]["TargetGroupArn"]
        except elb.exceptions.TargetGroupNotFoundException:
            pass
        return elb.create_target_group(
            Name=name, Protocol="HTTP", Port=3000, VpcId=self.cfg.vpc_id, TargetType="ip",
            HealthCheckPath="/", HealthCheckIntervalSeconds=15, HealthyThresholdCount=2,
            UnhealthyThresholdCount=3, Matcher={"HttpCode": "200-399"},
            Tags=[{"Key": "aakaario:app", "Value": slug}],
        )["TargetGroups"][0]["TargetGroupArn"]

    def ensure_route(self, host: str, target_group_arn: str) -> tuple[str, str]:
        """Host-header rule on the first listener shard with room. Returns (listener, rule)."""
        elb = self.client("elbv2")
        for listener in self.cfg.listener_arns:
            rules = elb.describe_rules(ListenerArn=listener)["Rules"]
            for rule in rules:
                for cond in rule.get("Conditions", []):
                    values = cond.get("HostHeaderConfig", {}).get("Values") or cond.get("Values") or []
                    if cond.get("Field") == "host-header" and host in values:
                        return listener, rule["RuleArn"]
        for listener in self.cfg.listener_arns:
            rules = elb.describe_rules(ListenerArn=listener)["Rules"]
            if len(rules) - 1 >= RULES_PER_LISTENER:   # minus the default rule
                continue
            used = {int(r["Priority"]) for r in rules if r["Priority"] != "default"}
            priority = next(p for p in range(1, 50_000) if p not in used)
            rule = elb.create_rule(
                ListenerArn=listener, Priority=priority,
                Conditions=[{"Field": "host-header", "HostHeaderConfig": {"Values": [host]}}],
                Actions=[{"Type": "forward", "TargetGroupArn": target_group_arn}],
            )["Rules"][0]
            return listener, rule["RuleArn"]
        raise DeployStepError("Hosting capacity is full right now; our team has been alerted.")

    def ensure_dns(self, host: str, listener_arn: str) -> str | None:
        """Alias <host> to the ALB shard that routes it. The Terraform wildcard
        record only covers shard 0, so apps on other shards need their own."""
        if not self.cfg.hosted_zone_id:
            return None
        elb = self.client("elbv2")
        lb_arn = elb.describe_listeners(ListenerArns=[listener_arn])["Listeners"][0]["LoadBalancerArn"]
        lb = elb.describe_load_balancers(LoadBalancerArns=[lb_arn])["LoadBalancers"][0]
        self.client("route53").change_resource_record_sets(
            HostedZoneId=self.cfg.hosted_zone_id,
            ChangeBatch={"Comment": "AakaarIO Deploy Agent", "Changes": [{
                "Action": "UPSERT",
                "ResourceRecordSet": {"Name": host, "Type": "A", "AliasTarget": {
                    "HostedZoneId": lb["CanonicalHostedZoneId"], "DNSName": lb["DNSName"],
                    "EvaluateTargetHealth": False}},
            }]},
        )
        return host

    def ensure_service(self, slug: str, task_def_arn: str, target_group_arn: str) -> str:
        ecs = self.client("ecs")
        name = f"app-{slug}"
        found = ecs.describe_services(cluster=self.cfg.cluster, services=[name]).get("services", [])
        active = [s for s in found if s.get("status") == "ACTIVE"]
        if active:
            return ecs.update_service(cluster=self.cfg.cluster, service=name, taskDefinition=task_def_arn,
                                      forceNewDeployment=True)["service"]["serviceArn"]
        return ecs.create_service(
            cluster=self.cfg.cluster, serviceName=name, taskDefinition=task_def_arn,
            desiredCount=1, launchType="FARGATE",
            networkConfiguration={"awsvpcConfiguration": {
                "subnets": self.cfg.subnets, "securityGroups": self.cfg.security_groups,
                "assignPublicIp": "DISABLED"}},
            loadBalancers=[{"targetGroupArn": target_group_arn, "containerName": "app",
                            "containerPort": 3000}],
            healthCheckGracePeriodSeconds=60,
            deploymentConfiguration={
                "deploymentCircuitBreaker": {"enable": True, "rollback": True},
                "minimumHealthyPercent": 100, "maximumPercent": 200},
            propagateTags="SERVICE",
            enableExecuteCommand=False,
            tags=[{"key": "aakaario:app", "value": slug}],
        )["service"]["serviceArn"]

    def wait_stable(self, slug: str) -> None:
        ecs = self.client("ecs")
        deadline = time.monotonic() + self.cfg.stable_timeout_seconds
        name = f"app-{slug}"
        while True:
            svc = ecs.describe_services(cluster=self.cfg.cluster, services=[name])["services"][0]
            deployments = svc.get("deployments", [])
            primary = next((d for d in deployments if d.get("status") == "PRIMARY"), {})
            if primary.get("rolloutState") == "FAILED":
                raise DeployStepError("The new version failed its health checks and was rolled back.")
            if len(deployments) == 1 and primary.get("runningCount", 0) >= svc.get("desiredCount", 1):
                return
            if time.monotonic() > deadline:
                raise DeployStepError("The app did not become healthy in time.")
            self._sleep(self._poll)

    # ── teardown ────────────────────────────────────────────────────────────
    def destroy(self, slug: str, resources: dict) -> None:
        ecs, elb = self.client("ecs"), self.client("elbv2")
        name = f"app-{slug}"
        try:
            ecs.update_service(cluster=self.cfg.cluster, service=name, desiredCount=0)
            ecs.delete_service(cluster=self.cfg.cluster, service=name, force=True)
        except Exception as e:  # noqa: BLE001
            log.info("service %s not deleted: %s", name, e)
        if resources.get("rule_arn"):
            try:
                elb.delete_rule(RuleArn=resources["rule_arn"])
            except Exception as e:  # noqa: BLE001
                log.info("rule not deleted: %s", e)
        if resources.get("target_group_arn"):
            try:
                elb.delete_target_group(TargetGroupArn=resources["target_group_arn"])
            except Exception as e:  # noqa: BLE001
                log.info("target group not deleted: %s", e)


__all__ = ["AwsDeployer", "DeployConfig", "DeployStepError", "RULES_PER_LISTENER"]
