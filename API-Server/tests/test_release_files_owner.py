import pytest

from app.maintenance import crew_tools
from app.sitehost import engine as site
from app.sitehost import sourcefs


def test_release_files_are_only_read_for_the_owner(monkeypatch, tmp_path):
    read = []

    def fake_get(owner_uid, dep_id):
        if owner_uid != "owner-1":
            raise site.DeployError("NOT_FOUND", "Deployment not found.", 404)
        return {"id": dep_id}

    monkeypatch.setattr(site, "get_deployment", fake_get)
    monkeypatch.setattr(sourcefs, "read_tree", lambda root: read.append(root) or {"index.html": "ok"})
    from app.sitehost import sites
    monkeypatch.setattr(sites, "artifact_dir", lambda ctx, dep: tmp_path)

    assert crew_tools._read_release_files("owner-1", "dep-1") == {"index.html": "ok"}
    with pytest.raises(site.DeployError):
        crew_tools._read_release_files("someone-else", "dep-1")
    assert len(read) == 1  # the other user's call never reached the files
