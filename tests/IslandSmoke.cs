using System;
using System.IO;
using System.Net;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Interop;

namespace PushUps
{
    internal static class IslandSmoke
    {
        internal static void Require(bool expected, string message)
        {
            if (!expected) throw new Exception("FAIL " + message);
            Console.WriteLine("OK " + message);
        }

        [STAThread]
        public static int Main(string[] args)
        {
            // Temporary journal, no preference changes and no Startup registration.
            var folder = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "test-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(Path.Combine(folder, "PushupIsland"));
            File.WriteAllText(Path.Combine(folder, "PushupIsland", "count.txt"), "42");
            var store = new CounterStore(folder);
            Require(store.Read() == 42 && store.Today == 0, "legacy total without invented history");
            var t = new DateTime(2026,1,1,23,58,50,DateTimeKind.Local);
            store.Add(1,t,true); store.Add(1,t.AddSeconds(5),true);
            store.Add(1,t.AddSeconds(65),true); store.Add(1,t.AddSeconds(70),true);
            var journal = new JavaScriptSerializer().Deserialize<Journal>(store.Snapshot());
            Require(journal.sets.Count == 3 && journal.sets[0].reps == 2, "one minute / midnight boundaries");
            store.Subtract(); store.Subtract();
            Require(new CounterStore(folder).Read()==44, "durable total after restart");
            var sets = new CounterStore(Path.Combine(folder, "sets"));
            sets.Read();
            for (int i=0; i<40; i++) sets.Add(1,t,true);
            Require(sets.OpenReps(t)==40, "quick clicks form one set");
            var first = new JavaScriptSerializer().Deserialize<Journal>(sets.Snapshot()).sets[0];
            sets.Split(first.id,40,20,t);
            var split = new JavaScriptSerializer().Deserialize<Journal>(sets.Upload(true));
            Require(split.sets.Count==2 && split.sets[0].reps==20 && split.sets[1].reps==20 &&
                    split.sets[0].id!=split.sets[1].id && sets.Total==40, "split preserves total and uploads both sets");
            try { sets.Split(first.id,40,20,t); throw new Exception("Stale split accepted"); }
            catch (ArgumentException) {}
            sets.Add(1,t,true);
            sets.FinishSet(t);
            sets.Add(1,t.AddSeconds(1),true);
            Require(sets.OpenReps(t.AddSeconds(1))==1 && sets.Total==42, "explicit finish separates consecutive sets");
            if (Array.IndexOf(args, "--store-only") >= 0) return 0;
            var app = new Application();
            var island = new IslandWindow(store, false);
            app.MainWindow = island;
            new WindowInteropHelper(island).EnsureHandle();
            app.Startup += async delegate {
                try { await island.RunChecks(); app.Shutdown(0); }
                catch (Exception ex) { Console.Error.WriteLine(ex.ToString());app.Shutdown(1); }
            };
            return app.Run();
        }
    }

    public partial class IslandWindow
    {
        internal async Task RunChecks()
        {
            Console.WriteLine("Animation setting: " + animate + " / Windows: " + SystemParameters.ClientAreaAnimation);
            animate = true;
            for (int n=0;n<3;n++)
            {
                AnimateIsland(true);
                await Task.Delay(95);
                double y=IslandSlide.Y;
                Console.WriteLine("enter sample: "+y);
                IslandSmoke.Require(IsVisible && y > HiddenOffset && Math.Abs(y)>0.001, "intermediate entrance frame");
                await Task.Delay(320);
                IslandSmoke.Require(IsVisible && Math.Abs(IslandSlide.Y)<0.001 && !IslandSlide.HasAnimatedProperties, "visible, animation clock released");
                AnimateIsland(false);
                await Task.Delay(70);
                IslandSmoke.Require(IsVisible && IslandSlide.Y > HiddenOffset && IslandSlide.Y < 0, "intermediate exit frame");
                if(n==1)
                {
                    AnimateIsland(true);
                    await Task.Delay(365);
                    IslandSmoke.Require(IsVisible && IslandSlide.Y==0 && !Topmost, "interrupted exit reversed");
                    AnimateIsland(false);
                }
                await Task.Delay(225);
                IslandSmoke.Require(!IsVisible && !Topmost && !IslandSlide.HasAnimatedProperties, "clean hide");
            }
            animate = false;
            AnimateIsland(true);
            IslandSmoke.Require(IsVisible && IslandSlide.Y==0, "manual motion off");
            AnimateIsland(false);
            IslandSmoke.Require(!IsVisible, "instant hide");
            server.Start();
            await Task.Run(delegate {
                using(var web=new WebClient())
                {
                    web.Encoding=Encoding.UTF8;
                    var html = web.DownloadString(StatisticsServer.Url);
                    IslandSmoke.Require(html.Contains("push-ups") && html.Contains("app.js"), "local dashboard");
                    web.Headers["X-Push-Ups"]="1";
                    var v = web.DownloadString(StatisticsServer.Url+"api/island");
                    var json=new JavaScriptSerializer();
                    IslandSmoke.Require(json.Deserialize<Journal>(v).baseline==42, "local journal");
                    web.Headers["Content-Type"]="application/json";
                    web.Headers["Origin"]=StatisticsServer.Url.TrimEnd('/');
                    web.Headers["X-Push-Ups"]="1";
                    var result=web.UploadString(StatisticsServer.Url+"api/add",json.Serialize(new {day=DateTime.Today.ToString("yyyy-MM-dd"),time="11:30",reps=16}));
                    IslandSmoke.Require(json.Deserialize<Journal>(result).sets.Count==2,"record one full set");
                }
            });
            IslandSmoke.Require(store.Total==60 && CountReadout.Text=="60","browser updates island readout");
            var fake = new CounterStore(Path.Combine(store.Folder, "link-test"));
            fake.Read();
            fake.Add(8,DateTime.Now,true);
            string proof=Guid.NewGuid().ToString("N")+Guid.NewGuid().ToString("N").Substring(0,11);
            int uploads=0;
            Func<string,string,string,ClubReply> transport=(action,body,access)=>{
                if(action=="pair")return new ClubReply { token=proof };
                if(access!=proof)throw new Exception("missing pairing");
                if(action=="unlink")return new ClubReply();
                var input=new JavaScriptSerializer().Deserialize<Journal>(body);
                if(input.sets.Count!=1 || input.sets[0].reps!=8 || body.Contains("baseline"))throw new Exception("bad journal");
                uploads++;
                return new ClubReply {revision=input.revision,goal=100,extra=12,today=DateTime.Now.ToString("yyyy-MM-dd")};
            };
            using(var sync=new ClubSync(fake,delegate{},transport)){
                await sync.PairOrUnlink(false,Guid.NewGuid().ToString("N").Substring(0,12));
                await sync.Sync();
                IslandSmoke.Require(sync.Goal==100 && sync.Today==20 && uploads==1,"club goal and mobile total");
                IslandSmoke.Require(!File.ReadAllText(Path.Combine(fake.Folder,"island.link")).Contains(proof),"protected pairing on disk");
            }
            using(var restored=new ClubSync(fake,delegate{},transport)){
                await restored.Sync();
                IslandSmoke.Require(restored.Linked && uploads==2,"reconnect after restart");
                await restored.PairOrUnlink(true,null);
                IslandSmoke.Require(!restored.Linked,"unlink device");
            }
        }
    }
}
