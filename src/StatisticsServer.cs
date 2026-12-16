using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Threading;

namespace PushUps
{
    // Private loopback bridge. Only the local dashboard can read and write the journal.
    internal sealed class StatisticsServer : IDisposable
    {
#if ISLAND_SMOKE
        public const string Url = "http://127.0.0.1:48974/";
#else
        public const string Url = "http://127.0.0.1:48973/";
#endif
        private readonly HttpListener listener = new HttpListener();
        private readonly string root = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "web");
        private readonly Dispatcher dispatcher;
        private readonly CounterStore store;
        private readonly Action changed;
        private readonly ClubSync club;
        private static readonly Dictionary<string,string> Types = new Dictionary<string,string> {
            {".html","text/html; charset=utf-8"},{".js","text/javascript; charset=utf-8"},
            {".css","text/css; charset=utf-8"},{".svg","image/svg+xml"},{".webp","image/webp"},
            {".png","image/png"},{".woff2","font/woff2"},{".txt","text/plain; charset=utf-8"}
        };

        public StatisticsServer(CounterStore store, Action changed, ClubSync club)
        {
            this.store = store;
            this.club = club;
            this.changed = changed;
            dispatcher = Dispatcher.CurrentDispatcher;
            listener.Prefixes.Add(Url);
        }

        public void Start()
        {
            if (listener.IsListening) return;
            listener.Start();
            listener.BeginGetContext(Receive, null);
        }

        private void Receive(IAsyncResult result)
        {
            HttpListenerContext context;
            try
            {
                context = listener.EndGetContext(result);
                listener.BeginGetContext(Receive, null);
            }
            catch (ObjectDisposedException) { return; }
            catch (HttpListenerException) { return; }
            catch (InvalidOperationException) { return; }
            var response = context.Response;
            try
            {
                var request = context.Request;
                string path = request.Url.AbsolutePath;
                if (request.Headers["Host"] != new Uri(Url).Authority ||
                    !IPAddress.IsLoopback(request.RemoteEndPoint.Address)) { response.StatusCode = 403; return; }
                response.Headers["X-Content-Type-Options"] = "nosniff";
                response.Headers["Content-Security-Policy"] = "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'; img-src 'self' data:";
                response.Headers["Cache-Control"] = "no-store";
                if (path.StartsWith("/api/", StringComparison.Ordinal))
                {
                    if (request.Headers["X-Push-Ups"] != "1" ||
                        (request.Headers["Origin"] != null && request.Headers["Origin"] != Url.TrimEnd('/')))
                    { response.StatusCode = 403; return; }
                    bool get = request.HttpMethod == "GET" && path == "/api/island";
                    bool pairing = path == "/api/pair" || path == "/api/unlink";
                    bool post = request.HttpMethod == "POST" && (path == "/api/add" || path == "/api/remove" || path == "/api/split" || pairing);
                    if (!get && !post) { response.StatusCode = 404; return; }
                    Dictionary<string,object> body = null;
                    if (post)
                    {
                        if (request.ContentLength64 < 1 || request.ContentLength64 > 2048 ||
                            request.Headers["Origin"] != Url.TrimEnd('/') ||
                            (request.ContentType ?? "").Split(';')[0] != "application/json")
                        { response.StatusCode = 400; return; }
                        using (var stream = new StreamReader(request.InputStream, Encoding.UTF8))
                            body = new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(stream.ReadToEnd());
                        if (body == null) { response.StatusCode = 400; return; }
                    }
                    if (pairing)
                    {
                        string code = body.ContainsKey("code") ? body["code"] as string : null;
                        var task = dispatcher.Invoke(new Func<System.Threading.Tasks.Task<string>>(
                            () => club.PairOrUnlink(path == "/api/unlink", code)));
                        Send(response, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(task.GetAwaiter().GetResult()));
                        return;
                    }
                    string data = (string)dispatcher.Invoke(new Func<string>(delegate {
                        if (post)
                        {
                            if (path == "/api/add")
                            {
                                DateTime when;
                                if (!DateTime.TryParseExact((string)body["day"]+" "+(string)body["time"],
                                    "yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out when)
                                    || when.Date != DateTime.Today || !(body["reps"] is int))
                                    throw new ArgumentException();
                                store.Add((int)body["reps"], when, false);
                            }
                            else if (path == "/api/split")
                                store.Split((string)body["id"], (int)body["total"], (int)body["first"], DateTime.Now);
                            else store.Remove((string)body["id"]);
                            changed();
                        }
                        return store.Snapshot(club.Info());
                    }));
                    Send(response, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(data));
                    return;
                }
                if (request.HttpMethod != "GET" && request.HttpMethod != "HEAD") { response.StatusCode = 405; return; }
                if (path == "/") path = "/index.html";
                string mime;
                if (!Regex.IsMatch(path, @"^/(assets/)?[a-zA-Z0-9_-]+\.[a-z0-9]+$") ||
                    !Types.TryGetValue(Path.GetExtension(path), out mime)) { response.StatusCode = 404; return; }
                var file = Path.Combine(root, path.Substring(1));
                if (!File.Exists(file)) { response.StatusCode = 404; return; }
                Send(response, mime, File.ReadAllBytes(file));
            }
            catch (Exception ex)
            {
                try { response.StatusCode = ex.GetBaseException() is IOException ? 500 : 400; }
                catch (Exception) { /* Client closed the tab. */ }
            }
            finally { try { response.Close(); } catch (Exception) {} }
        }

        private static void Send(HttpListenerResponse response, string type, byte[] bytes)
        {
            response.ContentType = type;
            response.ContentLength64 = bytes.Length;
            response.OutputStream.Write(bytes, 0, bytes.Length);
        }

        public void Dispose() { listener.Close(); }
    }
}
