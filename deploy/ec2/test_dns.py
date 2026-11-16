# python3 deploy/ec2/test_dns.py — the DNS changes never reach mail or TXT records.
import unittest

import dns

MX = {"id": "1", "name": "aakaario.com", "type": "MX", "content": "smtp.google.com", "ttl": "600"}
SPF = {"id": "2", "name": "aakaario.com", "type": "TXT", "content": "v=spf1 ~all", "ttl": "600"}
APEX = {"id": "3", "name": "aakaario.com", "type": "A", "content": "216.198.79.1", "ttl": "600"}
WWW = {"id": "4", "name": "www.aakaario.com", "type": "CNAME", "content": "x.vercel-dns-017.com", "ttl": "600"}
DKIM = {"id": "5", "name": "google._domainkey.aakaario.com", "type": "CNAME", "content": "dkim.example", "ttl": "600"}
ALL = [MX, SPF, APEX, WWW, DKIM]
IP = "203.0.113.10"


class Plan(unittest.TestCase):
    def test_only_the_website_records_change(self):
        delete, create = dns.plan(ALL, IP)
        self.assertEqual({r["id"] for r in delete}, {"3", "4"})
        self.assertEqual({(r["name"], r["type"], r["content"]) for r in create}, {("", "A", IP), ("www", "A", IP)})

    def test_running_it_again_changes_nothing(self):
        done = [MX, SPF, DKIM, {**APEX, "content": IP}, {"id": "6", "name": "www.aakaario.com", "type": "A", "content": IP}]
        self.assertEqual(dns.plan(done, IP), ([], []))

    def test_restore_brings_the_old_records_back_and_leaves_mail_alone(self):
        now = [MX, SPF, DKIM, {**APEX, "id": "7", "content": IP}, {"id": "8", "name": "www.aakaario.com", "type": "A", "content": IP}]
        delete, create = dns.restore_plan(now, ALL)
        self.assertEqual({r["id"] for r in delete}, {"7", "8"})
        self.assertEqual({(r["name"], r["type"], r["content"]) for r in create},
                         {("", "A", "216.198.79.1"), ("www", "CNAME", "x.vercel-dns-017.com")})


class Warnings(unittest.TestCase):
    def test_a_forward_on_the_site_blocks_the_switch_but_others_do_not(self):
        forwards = [{"subdomain": "", "location": "https://a.example"}, {"subdomain": "blog", "location": "https://b.example"}]
        self.assertEqual(len(dns.warnings_for([], forwards)), 1)

    def test_a_caa_record_that_excludes_lets_encrypt_is_flagged(self):
        self.assertEqual(len(dns.warnings_for([{"type": "CAA", "content": '0 issue "digicert.com"'}], [])), 1)
        self.assertEqual(dns.warnings_for([{"type": "CAA", "content": '0 issue "letsencrypt.org"'}], []), [])


if __name__ == "__main__":
    unittest.main()
