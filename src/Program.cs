using System;
using System.IO;
using System.Security.Principal;
using System.Threading;
using System.Windows;
using System.Windows.Interop;

[assembly: System.Reflection.AssemblyTitle("push-ups")]
[assembly: System.Reflection.AssemblyProduct("push-ups")]
[assembly: System.Reflection.AssemblyDescription("Дневник отжиманий для Windows")]
[assembly: System.Reflection.AssemblyVersion("0.3.1.0")]
[assembly: System.Reflection.AssemblyFileVersion("0.3.1.0")]

namespace PushUps
{
    internal static class Program
    {
        public const string AppTitle = "push-ups";

        [STAThread]
        private static void Main(string[] args)
        {
            bool auto = Array.IndexOf(args, "--startup") >= 0;
            string userSid;
            using (WindowsIdentity identity = WindowsIdentity.GetCurrent()) userSid = identity.User.Value;
            string readyName = @"Local\push-ups.ready." + typeof(Program).Assembly.GetName().Version + "." + userSid;
            bool owns;
            using (var mutex = new Mutex(true, @"Local\push-ups." + userSid, out owns))
            using (var wake = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\push-ups.open." + userSid))
            {
                if (!owns)
                {
                    if (auto) return;
                    EventWaitHandle running;
                    if (EventWaitHandle.TryOpenExisting(readyName, out running))
                    {
                        using (running) wake.Set();
                    }
                    else
                    {
                        MessageBox.Show("Уже запущена другая версия push-ups. Для обновления открой push-ups-Setup.exe.\n\nЕсли пользуешься ZIP, закрой старый островок через значок в трее и запусти новую копию из распакованной папки.",
                            AppTitle, MessageBoxButton.OK, MessageBoxImage.Information);
                    }
                    return;
                }
                try
                {
                    if (!File.Exists(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "web", "paper.js")))
                        throw new IOException("Рядом с программой нужна папка web. Распакуй ZIP целиком или запусти push-ups-Setup.exe.");
                    var store = new CounterStore();
                    store.Read();
                    var app = new Application { ShutdownMode = ShutdownMode.OnMainWindowClose };
                    var island = new IslandWindow(store);
                    app.MainWindow = island;
                    new WindowInteropHelper(island).EnsureHandle();
                    var registration = ThreadPool.RegisterWaitForSingleObject(wake, delegate {
                        app.Dispatcher.BeginInvoke(new Action(island.OpenDashboard));
                    }, null, Timeout.Infinite, false);
                    try { StartupRegistration.Migrate(); }
                    catch (Exception ex) { island.Notify("Проверьте автозапуск", ex.Message); }
                    if (!auto && Array.IndexOf(args, "--stats") >= 0)
                        app.Dispatcher.BeginInvoke(new Action(island.OpenDashboard));
                    using (var ready = new EventWaitHandle(false, EventResetMode.ManualReset, readyName))
                    using (var update = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\push-ups.update." + userSid))
                    {
                        var shutdown = ThreadPool.RegisterWaitForSingleObject(update, delegate {
                            app.Dispatcher.BeginInvoke(new Action(island.Close));
                        }, null, Timeout.Infinite, true);
                        app.Startup += delegate {
                            ready.Set();
                            if (Array.IndexOf(args, "--installed") >= 0)
                                island.Notify("Островок готов", "Сверни окна, чтобы увидеть счётчик. Статистика открывается кнопкой с графиком.");
                        };
                        try { app.Run(); }
                        finally { ready.Reset(); shutdown.Unregister(null); registration.Unregister(null); }
                    }
                }
                catch (Exception ex)
                {
                    MessageBox.Show("Не удалось запустить push-ups.\n\n" + ex.Message,
                        AppTitle, MessageBoxButton.OK, MessageBoxImage.Error);
                }
                finally { mutex.ReleaseMutex(); }
            }
        }
    }
}
