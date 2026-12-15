using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;

namespace PushUps.Setup
{
    internal sealed class Install
    {
        private const string Link = "push-ups.lnk";
        public readonly string Folder;
        public string Exe { get { return Path.Combine(Folder, IslandUpdate.Name); } }
        public bool Upgrade { get { return IslandUpdate.IsIsland(Exe); } }
        public string Current { get { return Upgrade ? new Version(FileVersionInfo.GetVersionInfo(Exe).FileVersion).ToString(3) : ""; } }

        private static string Shortcut(Environment.SpecialFolder folder, string target)
        {
            string path = Path.Combine(Environment.GetFolderPath(folder), Link);
            if (target == null && !File.Exists(path)) return null;
            dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell", true));
            try
            {
                dynamic link = shell.CreateShortcut(path);
                try
                {
                    if (target != null)
                    {
                        if (File.Exists(path) && !IslandUpdate.IsIsland((string)link.TargetPath)) return null;
                        link.TargetPath = target;
                        link.WorkingDirectory = Path.GetDirectoryName(target);
                        link.IconLocation = target + ",0";
                        link.Arguments = "";
                        link.Description = "push-ups";
                        link.Save();
                    }
                    return (string)link.TargetPath;
                }
                finally { Marshal.ReleaseComObject((object)link); }
            }
            finally { Marshal.ReleaseComObject((object)shell); }
        }

        public Install()
        {
            using (var app = IslandUpdate.Running())
            {
                if (app != null) { Folder = Path.GetDirectoryName(app.MainModule.FileName); return; }
            }
            foreach (var location in new[] {Environment.SpecialFolder.Programs, Environment.SpecialFolder.Startup})
            {
                string saved = Shortcut(location, null);
                if (IslandUpdate.IsIsland(saved)) { Folder = Path.GetDirectoryName(saved); return; }
            }
            Folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "push-ups");
        }

        internal static List<string> Extract(string stage)
        {
            var files = new List<string>();
            using (var source = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip"))
            using (var zip = new ZipArchive(source, ZipArchiveMode.Read))
            {
                foreach (var item in zip.Entries)
                {
                    var name = item.FullName;
                    if (name != IslandUpdate.Name && !Regex.IsMatch(name, @"^web/(assets/)?[a-zA-Z0-9_-]+\.[a-z0-9]+$"))
                        throw new InvalidDataException("Проверь состав сборки.");
                    string file = Path.Combine(stage, name);
                    Directory.CreateDirectory(Path.GetDirectoryName(file));
                    using (var input = item.Open())
                    using (var output = new FileStream(file, FileMode.CreateNew, FileAccess.Write))
                    {
                        input.CopyTo(output);
                        if (output.Length != item.Length || item.Length == 0) throw new InvalidDataException(name);
                    }
                    files.Add(name);
                }
            }
            string exe = Path.Combine(stage, IslandUpdate.Name);
            if (!IslandUpdate.IsIsland(exe) || new Version(FileVersionInfo.GetVersionInfo(exe).FileVersion) != IslandUpdate.Version ||
                !files.Contains("web/index.html") || !files.Contains("web/app.js") || !files.Contains("web/paper.js") ||
                !files.Contains("web/style.css") || !files.Contains("web/assets/mark.svg"))
                throw new InvalidDataException("Скачай установщик ещё раз.");
            return files;
        }

        private static void CheckFolder(string folder)
        {
            if (Directory.Exists(folder) && (File.GetAttributes(folder) & FileAttributes.ReparsePoint) != 0)
                throw new IOException("Проверь путь к папке push-ups.");
        }

        internal static void Apply(string stage, string folder, List<string> files)
        {
            var backup = Path.Combine(stage, "backup");
            var moved = new List<string>();
            try
            {
                foreach (string name in files)
                {
                    string target = Path.Combine(folder, name);
                    string original = Path.Combine(backup, name);
                    Directory.CreateDirectory(Path.GetDirectoryName(target));
                    if (File.Exists(target))
                    {
                        Directory.CreateDirectory(Path.GetDirectoryName(original));
                        File.Move(target, original);
                    }
                    moved.Add(name);
                    File.Move(Path.Combine(stage, name), target);
                }
            }
            catch
            {
                moved.Reverse();
                foreach (string name in moved)
                {
                    string target = Path.Combine(folder, name);
                    string original = Path.Combine(backup, name);
                    if (File.Exists(target)) File.Move(target, Path.Combine(stage, name));
                    if (File.Exists(original)) File.Move(original, target);
                }
                throw;
            }
        }

        public void Run(bool stats)
        {
            if (File.Exists(Exe) && !Upgrade) throw new IOException("В папке уже есть другой файл push-ups.exe.");
            if (Upgrade && new Version(FileVersionInfo.GetVersionInfo(Exe).FileVersion) > IslandUpdate.Version)
                throw new IOException("У тебя уже стоит более новая версия.");
            CheckFolder(Folder);
            CheckFolder(Path.Combine(Folder, "web"));
            CheckFolder(Path.Combine(Folder, "web", "assets"));
            Directory.CreateDirectory(Folder);
            string stage = Path.Combine(Folder, ".push-ups-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(stage);
            bool cleanup = true;
            try
            {
                var files = Extract(stage);
                using (var previous = IslandUpdate.Running())
                {
                    IslandUpdate.Close(previous, Exe);
                    try { Apply(stage, Folder, files); }
                    catch
                    {
                        cleanup = !Directory.Exists(Path.Combine(stage,"backup")) ||
                            Directory.GetFiles(Path.Combine(stage,"backup"), "*", SearchOption.AllDirectories).Length == 0;
                        if (cleanup && previous != null && previous.HasExited && IslandUpdate.IsIsland(Exe))
                            IslandUpdate.Launch(Exe, "--startup").Dispose();
                        throw;
                    }
                }
                Shortcut(Environment.SpecialFolder.Programs, Exe);
                IslandUpdate.Start(Exe, stats);
            }
            finally
            {
                if (cleanup)
                {
                    try { Directory.Delete(stage, true); }
                    catch (IOException) {}
                    catch (UnauthorizedAccessException) {}
                }
            }
        }
    }
}
