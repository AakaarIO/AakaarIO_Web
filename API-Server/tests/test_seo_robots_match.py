import time

from app.maintenance.seo_audit import robots_allows


def test_basic_rules_still_work():
    rules = [(False, "/private"), (True, "/private/open"), (False, "/*.pdf$"), (False, "/tmp/*/cache")]
    assert robots_allows(rules, "/")
    assert not robots_allows(rules, "/private/x")
    assert robots_allows(rules, "/private/open/page")  # the longer Allow wins
    assert not robots_allows(rules, "/files/a.pdf")
    assert robots_allows(rules, "/files/a.pdf.html")  # `$` means the path must end there
    assert not robots_allows(rules, "/tmp/abc/cache/x")
    assert robots_allows(rules, "/tmp/abc/other")


def test_many_wildcards_cannot_hang_the_worker():
    rules = [(False, "/" + "*a" * 30 + "b")]
    started = time.monotonic()
    assert robots_allows(rules, "/" + "a" * 300)
    assert time.monotonic() - started < 1.0
