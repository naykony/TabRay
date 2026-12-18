"""Protocol test for the native host. Usage: host_test.py <tabray-host> (a mock or real xray must sit next to it)."""
import json, struct, subprocess, sys, threading, http.server, time, os, signal

host = sys.argv[1]
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(204); self.end_headers()
    def log_message(self, *a): pass
srv = http.server.HTTPServer(("127.0.0.1", 0), H)
threading.Thread(target=srv.serve_forever, daemon=True).start()
web = srv.server_address[1]

p = subprocess.Popen([host, "chrome-extension://bmcplocmhfiichjfpepjngaodaifedab/"], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
def tx(m):
    b = json.dumps(m).encode(); p.stdin.write(struct.pack("<I", len(b)) + b); p.stdin.flush()
def rx():
    n = struct.unpack("<I", p.stdout.read(4))[0]; return json.loads(p.stdout.read(n))
def call(m):
    tx(m); evs = []
    while True:
        r = rx()
        if r.get("id") == m["id"]: return r, evs
        evs.append(r)

cfg = {"outbounds": [{"protocol": "freedom", "tag": "proxy"}]}
r, _ = call({"id": 1, "cmd": "hello"}); print("hello", r); assert r["ok"] and r["xray"]
r, _ = call({"id": 2, "cmd": "start", "config": cfg, "port": 0}); print("start", {k: r[k] for k in ("ok", "port")}); assert r["ok"]
port = r["port"]
r, _ = call({"id": 3, "cmd": "status"}); assert r["running"] and r["port"] == port
r, ev = call({"id": 4, "cmd": "tcping", "items": [{"key": "a", "host": "127.0.0.1", "port": web}, {"key": "b", "host": "127.0.0.1", "port": 1}]})
print("tcping", ev); assert any(e["key"] == "a" and "ms" in e for e in ev) and any(e["key"] == "b" and "error" in e for e in ev)
r, ev = call({"id": 5, "cmd": "urltest", "url": f"http://127.0.0.1:{web}/", "items": [{"key": "a", "config": cfg}, {"key": "bad", "config": {"outbounds": [{"protocol": "broken"}]}}]})
print("urltest", ev); assert any(e["key"] == "a" and "ms" in e for e in ev) and any(e["key"] == "bad" and "error" in e for e in ev)
r, _ = call({"id": 6, "cmd": "start", "config": {"outbounds": [{"protocol": "broken"}]}}); print("bad start", r["error"]); assert not r["ok"]
r, _ = call({"id": 7, "cmd": "start", "config": cfg, "port": port}); assert r["ok"]
# kill xray behind the host's back -> "exited" event
out = subprocess.check_output(["pgrep", "-P", str(p.pid)]).split()
os.kill(int(out[0]), signal.SIGKILL)
e = rx(); print("event", e); assert e["event"] == "exited"
r, _ = call({"id": 8, "cmd": "start", "config": cfg, "port": port}); assert r["ok"]
child = int(subprocess.check_output(["pgrep", "-P", str(p.pid)]).split()[0])
p.stdin.close(); p.wait(timeout=5); time.sleep(0.3)
try:
    os.kill(child, 0); alive = open(f"/proc/{child}/stat").read().split()[2] != "Z"
except OSError: alive = False
assert not alive, "xray still running after the pipe closed"
print("ALL OK")
