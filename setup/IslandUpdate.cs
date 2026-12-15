using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Threading;

namespace PushUps.Setup
{
    // New versions close through the WPF dispatcher. For the original release,
    // ask Windows Restart Manager to close only this application, without force.
    internal static class IslandUpdate
    {
        internal static readonly string Sid = WindowsIdentity.GetCurrent().User.Value;
        internal static readonly Version Version = typeof(IslandUpdate).Assembly.GetName().Version;
        internal static string Name { get { return "push-ups.exe"; } }
        private const string CloseTip = "Закрой push-ups через значок в трее и нажми «Обновить» ещё раз.";

        public static bool IsIsland(string path)
        {
            if (!File.Exists(path) || !String.Equals(Path.GetFileName(path), Name, StringComparison.OrdinalIgnoreCase)) return false;
            var info = FileVersionInfo.GetVersionInfo(path);
            return info.ProductName == "push-ups" && info.OriginalFilename == Name && info.FileVersion != null;
        }

        public static Process Running()
        {
            foreach (var app in Process.GetProcessesByName("push-ups"))
            {
                try
                {
                    if (app.SessionId == Process.GetCurrentProcess().SessionId &&
                        !app.HasExited && IsIsland(app.MainModule.FileName)) return app;
                }
                catch (InvalidOperationException) {}
                catch (System.ComponentModel.Win32Exception) {}
                app.Dispose();
            }
            return null;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct Instance
        {
            public uint ProcessId;
            public System.Runtime.InteropServices.ComTypes.FILETIME Started;
        }
        [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)]
        static extern int RmStartSession(out uint session, int flags, StringBuilder key);
        [DllImport("rstrtmgr.dll")]
        static extern int RmRegisterResources(uint session, uint files, IntPtr list,
            uint count, [In] Instance[] apps, uint services, IntPtr names);
        [DllImport("rstrtmgr.dll")]
        static extern int RmShutdown(uint session, uint flags, IntPtr progress);
        [DllImport("rstrtmgr.dll")]
        static extern int RmEndSession(uint session);

        public static void Close(Process app, string path)
        {
            if (app == null || app.HasExited) return;
            if (!IsIsland(path) || !String.Equals(path, app.MainModule.FileName, StringComparison.OrdinalIgnoreCase))
                throw new IOException(CloseTip);
            EventWaitHandle update;
            if (EventWaitHandle.TryOpenExisting(@"Local\push-ups.update." + Sid, out update))
            {
                using (update) update.Set();
            }
            else
            {
                uint session;
                var start = app.StartTime.ToFileTimeUtc();
                var instance = new Instance { ProcessId = (uint)app.Id };
                instance.Started.dwLowDateTime = unchecked((int)start);
                instance.Started.dwHighDateTime = (int)(start >> 32);
                if (RmStartSession(out session, 0, new StringBuilder(33)) != 0) throw new IOException(CloseTip);
                try
                {
                    if (RmRegisterResources(session, 0, IntPtr.Zero, 1, new[] {instance}, 0, IntPtr.Zero) != 0)
                        throw new IOException(CloseTip);
                    if (RmShutdown(session, 0, IntPtr.Zero) != 0 && !app.HasExited) throw new IOException(CloseTip);
                }
                finally { RmEndSession(session); }
            }
            if (!app.WaitForExit(6000)) throw new IOException(CloseTip);
        }

        public static Process Launch(string exe, string args)
        {
            return Process.Start(new ProcessStartInfo(exe, args) {
                UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(exe)
            });
        }

        public static void Start(string exe, bool stats)
        {
            using (var app = Launch(exe, stats ? "--stats" : "--installed"))
            {
                for (int i = 0; i < 120 && !app.HasExited; i++)
                {
                    EventWaitHandle ready;
                    if (EventWaitHandle.TryOpenExisting(@"Local\push-ups.ready." + Version + "." + Sid, out ready))
                    {
                        using (ready) if (ready.WaitOne(100)) return;
                    }
                    else Thread.Sleep(100);
                }
                throw new IOException("Файлы обновлены. Проверь запуск push-ups через меню «Пуск».");
            }
        }
    }
}
