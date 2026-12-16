using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Web.Script.Serialization;

namespace PushUps
{
    internal sealed class Workout
    {
        public string id { get; set; }
        public string day { get; set; }
        public string time { get; set; }
        public int reps { get; set; }
        public bool quick { get; set; }
        public long tick { get; set; }
    }

    internal sealed class Journal
    {
        public long baseline { get; set; }
        public List<Workout> sets { get; set; }
        public string device { get; set; }
        public long revision { get; set; }
    }

    // One writer, always called on the island's Dispatcher. Commit before publishing a change.
    internal sealed class CounterStore
    {
        private readonly string path;
        private readonly string oldPath;
        private readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 32 * 1024 * 1024 };
        private Journal state;

        public CounterStore() : this(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)) {}
        internal CounterStore(string root)
        {
            path = Path.Combine(root, "push-ups", "training.json");
            oldPath = Path.Combine(root, "PushupIsland", "count.txt");
        }

        public long Total { get { return checked(state.baseline + state.sets.Sum(s => (long)s.reps)); } }
        public int Today { get { return state.sets.Where(s => s.day == Day(DateTime.Now)).Sum(s => s.reps); } }
        private static string Day(DateTime date) { return date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture); }

        public long Read()
        {
            if (File.Exists(path))
            {
                try
                {
                    state = json.Deserialize<Journal>(File.ReadAllText(path));
                    if (state == null || state.sets == null || state.baseline < 0 ||
                        String.IsNullOrEmpty(state.device) || state.sets.Any(s => s == null || s.reps < 1))
                        throw new FormatException();
                    return Total;
                }
                catch (Exception ex)
                {
                    throw new IOException("Повреждён журнал " + path + ". Проверьте копию .bak.", ex);
                }
            }
            long start = 0;
            if (File.Exists(oldPath) && !long.TryParse(File.ReadAllText(oldPath).Trim(), NumberStyles.None,
                CultureInfo.InvariantCulture, out start))
                throw new IOException("Проверьте старый счёт в " + oldPath);

            Commit(new Journal { baseline = start, sets = new List<Workout>(), device = Guid.NewGuid().ToString("N") });
            return Total;
        }

        internal string Device { get { return state.device; } }
        internal long Revision { get { return state.revision; } }
        internal string Folder { get { return Path.GetDirectoryName(path); } }
        internal string Upload(bool include)
        {
            if (!include) return json.Serialize(new { device = state.device, revision = state.revision });
            return json.Serialize(new { device = state.device, revision = state.revision,
                sets = state.sets.Select(s => new { s.id, s.day, s.time, s.reps }).ToArray() });
        }
        public string Snapshot(object link = null)
        {
            return json.Serialize(new { state.device, state.revision, state.baseline, state.sets, link = link });
        }

        private Journal Copy()
        {
            return new Journal { baseline = state.baseline, device = state.device,
                revision = state.revision + 1, sets = new List<Workout>(state.sets) };
        }

        private static bool IsOpen(Workout last, DateTime when)
        {
            if (last == null || !last.quick || last.day != Day(when)) return false;
            long elapsed = when.ToUniversalTime().Ticks - last.tick;
            return elapsed >= 0 && elapsed < TimeSpan.FromSeconds(60).Ticks;
        }

        internal int OpenReps(DateTime when)
        {
            var last = state.sets.LastOrDefault();
            return IsOpen(last, when) ? last.reps : 0;
        }

        private static Workout Part(Workout source, string id, int reps)
        {
            return new Workout { id = id, day = source.day, time = source.time, reps = reps,
                quick = false, tick = source.tick };
        }

        internal void FinishSet(DateTime when)
        {
            var last = state.sets.LastOrDefault();
            if (!IsOpen(last, when)) return;
            var next = Copy();
            next.sets[next.sets.Count - 1] = Part(last, last.id, last.reps);
            Commit(next);
        }

        internal void Split(string id, int total, int first, DateTime when)
        {
            int index = state.sets.FindIndex(s => s.id == id);
            if (index < 0 || first < 1 || first >= total) throw new ArgumentException();
            var source = state.sets[index];
            if (source.day != Day(when) || source.reps != total) throw new ArgumentException();
            var next = Copy();
            next.sets[index] = Part(source, id, first);
            next.sets.Insert(index + 1, Part(source, Guid.NewGuid().ToString("N"), total - first));
            Commit(next);
        }

        public void Add(int reps, DateTime when, bool quick)
        {
            if (reps < 1 || reps > 9999 || Total > long.MaxValue - reps)
                throw new ArgumentOutOfRangeException("reps");
            var next = Copy();
            var last = next.sets.LastOrDefault();
            long tick = when.ToUniversalTime().Ticks;
            bool join = quick && IsOpen(last, when) && last.reps + reps <= 9999;
            var record = new Workout { day = Day(when), time = when.ToString("HH:mm", CultureInfo.InvariantCulture),
                id = join ? last.id : Guid.NewGuid().ToString("N"), reps = reps + (join ? last.reps : 0),
                quick = quick, tick = tick };
            if (join) next.sets[next.sets.Count-1] = record;
            else next.sets.Add(record);
            Commit(next);
        }

        public void Remove(string id)
        {
            var next = Copy();
            if (next.sets.RemoveAll(s => s.id == id) != 1)
                throw new ArgumentException("Подход уже удалён.");
            Commit(next);
        }

        public void Subtract()
        {
            if (Total == 0) return;
            var next = Copy();
            var last = next.sets.LastOrDefault();
            if (last == null) next.baseline--;
            else if (last.reps == 1) next.sets.RemoveAt(next.sets.Count-1);
            else next.sets[next.sets.Count-1] = new Workout { id = last.id, day = last.day, time = last.time,
                quick = last.quick, tick = last.tick, reps = last.reps - 1 };
            Commit(next);
        }

        private void Commit(Journal next)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            string temp = path + ".pending";
            byte[] data = Encoding.UTF8.GetBytes(json.Serialize(next));
            using (var stream = new FileStream(temp, FileMode.Create, FileAccess.Write, FileShare.None))
            {
                stream.Write(data, 0, data.Length);
                stream.Flush(true);
            }
            if (File.Exists(path)) File.Replace(temp, path, path + ".bak");
            else File.Move(temp, path);
            state = next;
        }
    }
}
