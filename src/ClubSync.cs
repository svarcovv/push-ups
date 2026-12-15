using System;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Threading;

namespace PushUps
{
    internal sealed class ClubReply
    {
        public string token { get; set; }
        public string name { get; set; }
        public int avatar { get; set; }
        public int goal { get; set; }
        public string today { get; set; }
        public long extra { get; set; }
        public long revision { get; set; }
        public bool resend { get; set; }
    }

    // The local journal is the durable queue. Acknowledgements apply only to the sent revision.
    internal sealed class ClubSync : IDisposable
    {
        private const string Url = "https://push-ups.fun/api/island/";
        private readonly CounterStore store;
        private readonly Action refresh;
        private readonly string file;
        private readonly byte[] entropy;
        private readonly DispatcherTimer timer;
        private readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 32 * 1024 * 1024 };
        private readonly Func<string, string, string, ClubReply> send;
        private string token;
        private long sent = -1;
        private DateTime retry = DateTime.MinValue;
        private DateTime nextPoll = DateTime.MinValue;
        private bool disposed, working;
        private ClubReply last;
        private string status = "Получи код в личном кабинете на push-ups.fun.";
        internal ClubSync(CounterStore store, Action refresh, Func<string,string,string,ClubReply> transport = null)
        {
            this.store = store;
            this.refresh = refresh;
            send = transport ?? Post;
            file = Path.Combine(store.Folder, "island.link");
            entropy = Encoding.UTF8.GetBytes("push-ups/" + store.Device);
            try
            {
                if (File.Exists(file))
                {
                    token = Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(file), entropy, DataProtectionScope.CurrentUser));
                    status = "Подключаемся к клубу...";
                }
            }
            catch (Exception) { token = null; status = "Свяжи этот ПК с сайтом заново."; }
            timer = new DispatcherTimer(DispatcherPriority.Background) { Interval = TimeSpan.FromSeconds(2) };
            timer.Tick += Tick;
            if (transport == null) timer.Start();
        }
        internal int Goal { get { return last == null ? 0 : last.goal; } }
        internal long Today { get { return store.Today + (last != null && last.today == DateTime.Now.ToString("yyyy-MM-dd") ? last.extra : 0); } }
        internal bool Linked { get { return token != null; } }
        internal object Info()
        {
            return new { linked = Linked, status = status, goal = Goal, today = last == null ? null : last.today,
                extra = last == null ? 0 : last.extra, name = last == null ? null : last.name, avatar = last == null ? 0 : last.avatar };
        }
        private static ClubReply Post(string action, string body, string key)
        {
            var request = (HttpWebRequest)WebRequest.Create(Url + action);
            request.Method = "POST";
            request.AllowAutoRedirect = false;
            request.Timeout = 14000;
            request.ReadWriteTimeout = 14000;
            request.ContentType = "application/json";
            request.Headers["X-Push-Ups"] = "1";
            if (key != null) request.Headers["Authorization"] = "Bearer " + key;
            var bytes = Encoding.UTF8.GetBytes(body);
            request.ContentLength = bytes.Length;
            using (var stream = request.GetRequestStream()) stream.Write(bytes, 0, bytes.Length);
            using (var response = (HttpWebResponse)request.GetResponse())
            using (var reader = new StreamReader(response.GetResponseStream(), Encoding.UTF8))
            {
                if (response.StatusCode != HttpStatusCode.OK || !response.ContentType.StartsWith("application/json"))
                    throw new InvalidDataException();
                return new JavaScriptSerializer().Deserialize<ClubReply>(reader.ReadToEnd());
            }
        }
        private static int Status(Exception ex)
        {
            var error = ex as WebException;
            using (var response = error == null ? null : error.Response as HttpWebResponse)
                return response == null ? 0 : (int)response.StatusCode;
        }
        private void Forget()
        {
            token = null; last = null; sent = -1;
            status = "Этот ПК отключён. Для подключения нужен новый код.";
            if (File.Exists(file)) File.Delete(file);
        }
        internal async Task<string> PairOrUnlink(bool unlink, string code)
        {
            if (working || disposed) return json.Serialize(new { error = "Идёт обмен с сайтом. Подожди пару секунд." });
            working = true;
            try
            {
                if (unlink)
                {
                    if (Linked)
                    {
                        var body = json.Serialize(new { device = store.Device });
                        try { await Task.Run(() => send("unlink", body, token)); }
                        catch (Exception ex) { if (Status(ex) != 401) throw; }
                    }
                    Forget();
                }
                else
                {
                    if (Linked) return json.Serialize(new { error = "Сначала отключи этот ПК." });
                    code = Regex.Replace(code ?? "", @"[\s-]", "").ToUpperInvariant();
                    if (!Regex.IsMatch(code, "^[0-9A-F]{12}$")) return json.Serialize(new { error = "Нужны 12 знаков из кабинета на сайте." });
                    var body = json.Serialize(new { device = store.Device, code = code });
                    var answer = await Task.Run(() => send("pair", body, null));
                    if (!Regex.IsMatch(answer.token ?? "", "^[a-zA-Z0-9_-]{43}$")) throw new InvalidDataException();
                    var encrypted = ProtectedData.Protect(Encoding.UTF8.GetBytes(answer.token), entropy, DataProtectionScope.CurrentUser);
                    File.WriteAllBytes(file + ".pending", encrypted);
                    if (File.Exists(file)) File.Replace(file + ".pending", file, null);
                    else File.Move(file + ".pending", file);
                    token = answer.token;
                    status = "Передаём журнал на сайт...";
                    retry = DateTime.MinValue;
                    sent = -1;
                }
                refresh();
                return store.Snapshot(Info());
            }
            catch (Exception ex)
            {
                var codeHttp = Status(ex);
                return json.Serialize(new { error = codeHttp == 401 ? "Неверный код или истекли пять минут. Запроси новый код." :
                    codeHttp == 409 ? "Проверь подключённые устройства в профиле." : "Не удалось связаться с сайтом. Проверь подключение." });
            }
            finally { working = false; }
        }
        private async void Tick(object sender, EventArgs e) { await Sync(); }
        internal async Task Sync()
        {
            if (!Linked || working || disposed || DateTime.UtcNow < retry ||
                (sent == store.Revision && DateTime.UtcNow < nextPoll)) return;
            working = true;
            try
            {
                long revision = store.Revision;
                var body = store.Upload(sent != revision);
                var result = await Task.Run(() => send("sync", body, token));
                if (disposed) return;
                if (result.resend) { sent = -1; return; }
                if (result.goal < 1 || result.goal > 9999 || result.revision != revision) throw new InvalidDataException();
                last = result;
                sent = revision;
                nextPoll = DateTime.UtcNow.AddSeconds(20);
                status = "Синхронизация включена. Цель и профиль берём с сайта.";
                refresh();
            }
            catch (Exception ex)
            {
                int failure = Status(ex);
                retry = DateTime.UtcNow.AddSeconds(25);
                if (failure == 401)
                {
                    try { Forget(); } catch (IOException) {} catch (UnauthorizedAccessException) {}
                }
                else status = failure == 409 ? "На сайте версия новее. Проверь журнал на этом ПК." :
                    failure == 400 || failure == 413 ? "Проверь даты и размер журнала на ПК." :
                    "Сайт недоступен. Повторим отправку автоматически.";
                if (!disposed) refresh();
            }
            finally { working = false; }
        }
        public void Dispose() { disposed = true; timer.Stop(); timer.Tick -= Tick; }
    }
}
