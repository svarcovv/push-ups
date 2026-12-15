using System;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;

namespace PushUps
{
    internal static class StartupRegistration
    {
        private static readonly string Folder = Environment.GetFolderPath(Environment.SpecialFolder.Startup);
        private static readonly string ShortcutPath = Path.Combine(Folder, "push-ups.lnk");
        private static readonly string Legacy = Path.Combine(Folder, "PushupIsland.lnk");
        private static readonly string Executable = Assembly.GetEntryAssembly().Location;
        private static readonly string Working = Path.GetDirectoryName(Executable);

        private static bool Check(string path, bool old)
        {
            if (!File.Exists(path)) return false;
            dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell", true));
            try
            {
                dynamic link = shell.CreateShortcut(path);
                try
                {
                    string target = link.TargetPath;
                    if (old) return String.Equals(Path.GetFileName(target), "PushupIsland.exe", StringComparison.OrdinalIgnoreCase);
                    return String.Equals(target, Executable, StringComparison.OrdinalIgnoreCase)
                        && String.Equals((string)link.WorkingDirectory, Working, StringComparison.OrdinalIgnoreCase)
                        && (string)link.Arguments == "--startup";
                }
                finally { Marshal.ReleaseComObject((object)link); }
            }
            finally { Marshal.ReleaseComObject((object)shell); }
        }

        public static bool IsEnabled() { return Check(ShortcutPath, false); }

        public static void Migrate()
        {
            if (Check(Legacy, true) || File.Exists(ShortcutPath) && !IsEnabled()) SetEnabled(true);
        }

        public static void SetEnabled(bool enabled)
        {
            if (!enabled)
            {
                if (IsEnabled()) File.Delete(ShortcutPath);
                if (Check(Legacy, true)) File.Delete(Legacy);
                return;
            }
            Directory.CreateDirectory(Folder);
            dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell", true));
            try
            {
                dynamic link = shell.CreateShortcut(ShortcutPath);
                try
                {
                    link.TargetPath = Executable;
                    link.Arguments = "--startup";
                    link.WorkingDirectory = Working;
                    link.Description = Program.AppTitle;
                    link.IconLocation = Executable + ",0";
                    link.Save();
                }
                finally { Marshal.ReleaseComObject((object)link); }
            }
            finally { Marshal.ReleaseComObject((object)shell); }
            if (!IsEnabled()) throw new IOException("Windows не сохранила ярлык.");
            if (Check(Legacy, true)) File.Delete(Legacy);
        }
    }
}
