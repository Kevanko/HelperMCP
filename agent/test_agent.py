# regression check: python agent/test_agent.py   (the key-name table must stay a dict: it once got shadowed by the Esc-menu queue and press_key Enter failed)
import importlib.util
spec = importlib.util.spec_from_file_location("hmagent", __file__.replace("test_agent.py", "agent.py")); m = importlib.util.module_from_spec(spec)
try: spec.loader.exec_module(m)
except SystemExit: pass
assert isinstance(m.KEYS, dict) and m.KEYS["enter"] == "Return", "KEYS must be the key-name table"
assert hasattr(m, "KEYQ"), "the Esc-menu queue is KEYQ"
print("agent key table ok")
import json, os, time
if os.path.isdir("/proc/self"):   # Linux: the live System panel snapshot reads /proc
    m.sys_snap(); time.sleep(0.3); j = json.loads(m.sys_snap())
    assert j["ramTotal"] > 0 and j["n"] > 0 and 0 <= j["mem"] <= 100 and 0 <= j["cpu"] <= 100, j
    assert all(len(r) == 7 and isinstance(r[1], str) and r[6] in ("", "!") for r in j["p"]), j["p"][:2]
    assert os.getpid() in [r[0] for r in j["p"]] or j["p"], "the snapshot lists processes"
    print("system snapshot ok")

# File integrity: a short HTTP response must not overwrite an existing file.
import io, tempfile
from unittest.mock import patch
with tempfile.TemporaryDirectory() as folder:
    dest = os.path.join(folder, "saved")
    with open(dest, "wb") as target:
        target.write(b"original")
    for length in (8, 3):
        response = io.BytesIO(b"abc")
        response.headers = {"Content-Length": str(length)}
        with patch("urllib.request.urlopen", return_value=response):
            try:
                m.push_file({"path": dest, "url": "https://example.invalid/test"})
                assert length == 3
            except IOError as exc:
                assert length == 8 and "Incomplete download" in str(exc)
        with open(dest, "rb") as target:
            assert target.read() == (b"original" if length == 8 else b"abc")
        assert os.listdir(folder) == ["saved"]
