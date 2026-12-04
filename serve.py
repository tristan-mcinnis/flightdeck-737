# Static server for local play. Sends no-cache headers so the browser always
# loads the latest files after an edit.
import http.server
import sys


class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def log_message(self, *args):
        pass


port = int(sys.argv[1]) if len(sys.argv) > 1 else 5737
print(f'Flightdeck 737 at http://localhost:{port}')
http.server.ThreadingHTTPServer(('', port), NoCache).serve_forever()
