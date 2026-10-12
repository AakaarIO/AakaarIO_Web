"""Agent 4 (Connect) bundling and Agent 5 (Deploy) on AWS, against moto."""
import io
import json
import zipfile

import boto3
import pytest
from moto import mock_aws

from app.agents.deploy import aws as aws_mod
from app.agents.deploy import engine as eng
from app.agents.deploy.bundle import BundleError, app_slug, assemble
from app.models.deployment import DeploymentStatus

APP_FILES = [
    {"path": "package.json", "content": json.dumps({"name": "shop", "dependencies": {"next": "15", "express": "4"}})},
    {"path": "app/page.tsx", "content": "export default function P(){return null}"},
    {"path": "server/index.ts", "content": "import express from 'express'"},
    {"path": "prisma/schema.prisma", "content": "datasource db { provider = \"postgresql\" url = env(\"DATABASE_URL\") }"},
    {"path": ".env", "content": "STRIPE=sk_live_secret"},
    {"path": "Dockerfile", "content": "FROM evil"},
]


def test_connect_wires_frontend_to_backend_and_hardens():
    b = assemble(APP_FILES, slug="shop-1", host="shop-1.apps.test")
    z = zipfile.ZipFile(io.BytesIO(b.zip_bytes))
    names = set(z.namelist())
    assert {"Dockerfile", "aakaar.start.sh", "buildspec.yml", "next.config.mjs", "deploy/kubernetes.yaml"} <= names
    assert ".env" not in names, "secret files must never enter the image"
    assert "FROM evil" not in z.read("Dockerfile").decode()
    assert "USER app" in z.read("Dockerfile").decode()
    assert "/api/:path*" in z.read("next.config.mjs").decode()
    assert json.loads(z.read("package.json"))["dependencies"]["tsx"]
    assert b.has_frontend and b.has_backend and b.has_database


def test_bundle_is_deterministic():
    assert assemble(APP_FILES, slug="s", host="h").sha256 == assemble(APP_FILES, slug="s", host="h").sha256


@pytest.mark.parametrize("bad", ["../etc/passwd", "/abs", "a/../../b", "C:/win", ".git/config", ""])
def test_connect_rejects_path_traversal(bad):
    with pytest.raises(BundleError):
        assemble([{"path": "package.json", "content": "{}"}, {"path": bad, "content": "x"}], slug="s", host="h")


def test_connect_requires_package_json():
    with pytest.raises(BundleError):
        assemble([{"path": "index.html", "content": "<p>"}], slug="s", host="h")


def test_slug_is_dns_safe_and_stable():
    s = app_slug("My Bakery!! Store", "u1", "p1")
    assert s == app_slug("My Bakery!! Store", "u1", "p1")
    assert len(s) <= 40 and all(c.isalnum() or c == "-" for c in s)
    assert s != app_slug("My Bakery!! Store", "u2", "p1")


def test_env_validation():
    with pytest.raises(BundleError):
        eng.validate_env({"DATABASE_URL": "x"})
    with pytest.raises(BundleError):
        eng.validate_env({"bad-key": "x"})
    assert eng.validate_env({"STRIPE_KEY": "x"}) == {"STRIPE_KEY": "x"}


def test_without_aws_the_deploy_is_bundled_not_failed(client, user):
    r = client.post("/api/v1/app/deploy", headers=user["headers"],
                    json={"project_id": "proj-a", "app_name": "Shop", "files": APP_FILES[:4]})
    assert r.status_code == 202, r.text
    dep_id = r.json()["deployment"]["id"]
    import time
    for _ in range(50):
        d = client.get(f"/api/v1/app/deploy/{dep_id}", headers=user["headers"]).json()
        if d["status"] not in ("PENDING", "BUILDING", "DEPLOYING"):
            break
        time.sleep(0.1)
    assert d["status"] == DeploymentStatus.BUNDLED.value


def test_deploy_is_owner_scoped(client, make_user):
    a, b = make_user(), make_user()
    r = client.post("/api/v1/app/deploy", headers=a["headers"],
                    json={"project_id": "proj-b", "app_name": "Shop", "files": APP_FILES[:4]})
    dep_id = r.json()["deployment"]["id"]
    assert client.get(f"/api/v1/app/deploy/{dep_id}", headers=b["headers"]).status_code == 404
    assert client.delete(f"/api/v1/app/deploy/{dep_id}", headers=b["headers"]).status_code == 404


@mock_aws
def test_full_aws_deploy_against_moto(monkeypatch, make_user):
    region = "us-east-1"
    monkeypatch.setenv("AWS_DEFAULT_REGION", region)
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "testing")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "testing")
    s3 = boto3.client("s3", region_name=region)
    s3.create_bucket(Bucket="src-bucket")
    ec2 = boto3.client("ec2", region_name=region)
    vpc = ec2.create_vpc(CidrBlock="10.0.0.0/16")["Vpc"]["VpcId"]
    sub_a = ec2.create_subnet(VpcId=vpc, CidrBlock="10.0.1.0/24", AvailabilityZone=f"{region}a")["Subnet"]["SubnetId"]
    sub_b = ec2.create_subnet(VpcId=vpc, CidrBlock="10.0.2.0/24", AvailabilityZone=f"{region}b")["Subnet"]["SubnetId"]
    sg = ec2.create_security_group(GroupName="apps", Description="apps", VpcId=vpc)["GroupId"]
    elb = boto3.client("elbv2", region_name=region)
    lb = elb.create_load_balancer(Name="apps", Subnets=[sub_a, sub_b], SecurityGroups=[sg])["LoadBalancers"][0]
    default_tg = elb.create_target_group(Name="default", Protocol="HTTP", Port=80, VpcId=vpc)["TargetGroups"][0]
    listener = elb.create_listener(LoadBalancerArn=lb["LoadBalancerArn"], Protocol="HTTP", Port=80,
                                   DefaultActions=[{"Type": "forward", "TargetGroupArn": default_tg["TargetGroupArn"]}]
                                   )["Listeners"][0]["ListenerArn"]
    boto3.client("ecs", region_name=region).create_cluster(clusterName="apps")
    zone = boto3.client("route53", region_name=region).create_hosted_zone(
        Name="apps.test", CallerReference="t")["HostedZone"]["Id"].split("/")[-1]
    iam = boto3.client("iam", region_name=region)
    role = iam.create_role(RoleName="exec", AssumeRolePolicyDocument="{}")["Role"]["Arn"]
    boto3.client("codebuild", region_name=region).create_project(
        name="builder", source={"type": "S3", "location": "src-bucket/x"}, artifacts={"type": "NO_ARTIFACTS"},
        environment={"type": "LINUX_CONTAINER", "image": "aws/codebuild/standard:7.0",
                     "computeType": "BUILD_GENERAL1_SMALL", "privilegedMode": True},
        serviceRole=role)

    for k, v in {"DEPLOY_AWS_REGION": region, "DEPLOY_SOURCE_BUCKET": "src-bucket",
                 "DEPLOY_CODEBUILD_PROJECT": "builder", "DEPLOY_ECS_CLUSTER": "apps",
                 "DEPLOY_SUBNETS": f"{sub_a},{sub_b}", "DEPLOY_SECURITY_GROUPS": sg, "DEPLOY_VPC_ID": vpc,
                 "DEPLOY_ALB_LISTENER_ARNS": listener, "DEPLOY_APPS_DOMAIN": "apps.test",
                 "DEPLOY_EXECUTION_ROLE_ARN": role, "DEPLOY_HOSTED_ZONE_ID": zone}.items():
        monkeypatch.setenv(k, v)

    # moto has no CodeBuild/ECS runtime and no real app to probe: finish the
    # build, report the service as rolled out, and answer the HTTP check.
    real_get = aws_mod.AwsDeployer.client

    class FakeBuilds:
        def __init__(self, inner):
            self.inner = inner

        def __getattr__(self, n):
            return getattr(self.inner, n)

        def batch_get_builds(self, ids):
            return {"builds": [{"id": ids[0], "buildStatus": "SUCCEEDED"}]}

    def client(self, name):
        c = real_get(self, name)
        return FakeBuilds(c) if name == "codebuild" else c

    monkeypatch.setattr(aws_mod.AwsDeployer, "client", client)
    monkeypatch.setattr(aws_mod.AwsDeployer, "wait_stable", lambda self, slug: None)
    monkeypatch.setattr(eng, "_http_check", lambda url, attempts=6: None)

    u = make_user()
    dep, _ = eng.prepare_deployment(user_id=u["uid"], project_id="proj-aws", app_name="Bakery",
                                    files=APP_FILES[:4])
    import asyncio
    result = asyncio.run(eng.run_deployment(str(dep.id)))
    assert result["status"] == "LIVE"
    view = result["deployment"]
    assert view["url"] == f"https://{dep.app_slug}.apps.test"
    assert [s["name"] for s in view["steps"]][:3] == ["connect", "upload", "repository"]
    assert all(s["status"] == "done" for s in view["steps"])

    rules = elb.describe_rules(ListenerArn=listener)["Rules"]
    hosts = [c["HostHeaderConfig"]["Values"][0] for r in rules for c in r["Conditions"] if c["Field"] == "host-header"]
    assert f"{dep.app_slug}.apps.test" in hosts
    svc = boto3.client("ecs", region_name=region).describe_services(cluster="apps", services=[f"app-{dep.app_slug}"])
    assert svc["services"][0]["status"] == "ACTIVE"

    # Redeploy is idempotent: same rule reused, service updated, no duplicates.
    asyncio.run(eng.run_deployment(str(dep.id)))
    rules2 = elb.describe_rules(ListenerArn=listener)["Rules"]
    assert len(rules2) == len(rules)

    records = boto3.client("route53", region_name=region).list_resource_record_sets(HostedZoneId=zone)
    assert any(r["Name"].rstrip(".") == f"{dep.app_slug}.apps.test" and r["Type"] == "A"
               for r in records["ResourceRecordSets"])

    eng.destroy_deployment(str(dep.id))
    assert eng.get_deployment(str(dep.id)).status == "DELETED"
