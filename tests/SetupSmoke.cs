using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace PushUps.Setup
{
    internal static class SetupSmoke
    {
        public static int Main()
        {
            string root = Path.Combine(Path.GetTempPath(), "push-ups-test-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(root);
            try
            {
                string app = Path.Combine(root, "app");
                string stage = Path.Combine(root, "stage");
                Directory.CreateDirectory(app);
                var files = Install.Extract(stage);
                var path = Path.Combine(app, "push-ups.exe");
                var keep = Path.Combine(app, "training.json");
                File.WriteAllText(keep, "keep");
                File.WriteAllText(path, "previous");
                Directory.CreateDirectory(Path.Combine(app, "web", "paper.js"));
                bool failed = false;
                try { Install.Apply(stage, app, files); }
                catch (IOException) { failed = true; }
                catch (UnauthorizedAccessException) { failed = true; }
                if (!failed || File.ReadAllText(path) != "previous") throw new Exception("rollback");
                Directory.Delete(Path.Combine(app, "web", "paper.js"));
                Install.Apply(stage, app, files);
                if (!IslandUpdate.IsIsland(path) || File.ReadAllText(keep) != "keep" ||
                    files.Any(name => !File.Exists(Path.Combine(app, name)))) throw new Exception("update");
                Console.WriteLine("OK: payload, rollback, retry and preservation of local data");
                return 0;
            }
            finally { Directory.Delete(root, true); }
        }
    }
}
