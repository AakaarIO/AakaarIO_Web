from app.core.backend_gen.backend_code_parser import parse_backend_files

BODY = "export const x = 1;\nexport const y = 2;\nexport const z = 3;\n"


def _one(name):
    return parse_backend_files(f"// FILE: {name}\n{BODY}")


def test_normal_names_are_kept():
    assert _one("src/routes/tasks.ts")[0]["filename"] == "src/routes/tasks.ts"
    assert _one("prisma/schema.prisma")[0]["filename"] == "prisma/schema.prisma"
    assert _one("package.json")[0]["filename"] == "package.json"


def test_unsafe_names_are_dropped():
    for bad in [
        "../../etc/passwd.json",
        "/etc/cron.d/x.json",
        "src/../../x.ts",
        "C:\\win\\x.ts",
        "a\\b.ts",
        '"><img src=x onerror=alert(1)>.ts',
        "src/<script>.ts",
        "./x.ts",
    ]:
        assert _one(bad) == [], bad
