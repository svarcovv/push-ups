using System;
using System.IO;
using System.Security.Principal;
using System.Threading;
using System.Windows;
using System.Windows.Interop;

[assembly: System.Reflection.AssemblyTitle("push-ups")]
[assembly: System.Reflection.AssemblyProduct("push-ups")]
[assembly: System.Reflection.AssemblyDescription("Дневник отжиманий для Windows")]
[assembly: System.Reflection.AssemblyVersion("0.3.0.0")]
[assembly: System.Reflection.AssemblyFileVersion("0.3.0.0")]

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
            bool owns;
            using (var mutex = new Mutex(true, @"Local\push-ups." + userSid, out owns))
            using (var wake = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\push-ups.open." + userSid))
            {
                if (!owns)
                {
                    if (!auto) wake.Set();
                    return;
                }
                try
                {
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
                    try { app.Run(); }
                    finally { registration.Unregister(null); }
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
