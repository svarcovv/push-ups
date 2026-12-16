using System;
using System.Diagnostics;
using System.IO;
using System.Windows;
using Forms = System.Windows.Forms;

namespace PushUps
{
    public partial class IslandWindow : Window
    {
        private StatisticsServer server;
        private ClubSync club;
        private Forms.NotifyIcon tray;
        private System.Drawing.Icon appIcon;

        private void StartTray()
        {
            club = new ClubSync(store, UpdateReadout);
            server = new StatisticsServer(store, UpdateReadout, club);
            appIcon = System.Drawing.Icon.ExtractAssociatedIcon(System.Reflection.Assembly.GetExecutingAssembly().Location);
            var menu = new Forms.ContextMenuStrip();
            var startup = new Forms.ToolStripMenuItem("Запускать при входе в Windows");
            var animation = new Forms.ToolStripMenuItem("Анимация островка");
            menu.Items.Add("Открыть статистику", null, delegate { OpenDashboard(); });
            menu.Items.Add(startup);
            menu.Items.Add(animation);
            menu.Items.Add(new Forms.ToolStripSeparator());
            menu.Items.Add("push-ups " + typeof(Program).Assembly.GetName().Version.ToString(3)).Enabled = false;
            menu.Items.Add("Закрыть push-ups", null, delegate { Close(); });
            menu.Opening += delegate {
                try { startup.Checked = StartupRegistration.IsEnabled(); startup.Enabled = true; }
                catch (Exception) { startup.Enabled = false; }
                animation.Checked = animate;
            };
            startup.Click += delegate { SetStartup(!startup.Checked); };
            animation.Click += delegate { SetAnimation(!animate); };
            tray = new Forms.NotifyIcon { Icon = appIcon, Text = Program.AppTitle, ContextMenuStrip = menu, Visible = true };
            tray.DoubleClick += delegate { OpenDashboard(); };
        }

        public void Notify(string title, string message)
        {
            tray.ShowBalloonTip(3500, title, message, Forms.ToolTipIcon.Warning);
        }

        public void OpenDashboard()
        {
            if (closing) return;
            try
            {
                if (!File.Exists(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "web", "index.html")))
                    throw new IOException("Соберите проект через Build.cmd.");
                server.Start();
                using (Process browser = Process.Start(new ProcessStartInfo(StatisticsServer.Url) { UseShellExecute = true })) {}
            }
            catch (Exception ex) { Notify("Не удалось открыть статистику", ex.Message); }
        }

        private void OpenStatistics(object sender, RoutedEventArgs e) { OpenDashboard(); }

        private void RefreshContextMenu(object sender, RoutedEventArgs e)
        {
            int reps = store.OpenReps(DateTime.Now);
            FinishSetItem.IsEnabled = reps > 0;
            FinishSetItem.Header = reps > 0 ? "Завершить подход · " + reps : "Нет активного подхода";
            AnimationItem.IsChecked = animate;
            try { StartupItem.IsChecked = StartupRegistration.IsEnabled(); StartupItem.IsEnabled = true; }
            catch (Exception) { StartupItem.IsEnabled = false; }
        }
        private void ToggleAnimation(object sender, RoutedEventArgs e) { SetAnimation(AnimationItem.IsChecked); }
        private void SetAnimation(bool value)
        {
            try { IslandPreferences.SetAnimation(value); animate = value; }
            catch (Exception ex) { AnimationItem.IsChecked = animate; Notify("Настройка анимации", ex.Message); }
        }
        private void ToggleStartup(object sender, RoutedEventArgs e) { SetStartup(StartupItem.IsChecked); }
        private void SetStartup(bool value)
        {
            try { StartupRegistration.SetEnabled(value); }
            catch (Exception ex) { StartupItem.IsChecked = !value; Notify("Настройка автозапуска", ex.Message); }
        }
        private void CloseIsland(object sender, RoutedEventArgs e) { Close(); }
        private void StopTray()
        {
            club.Dispose();
            server.Dispose();
            tray.Visible = false;
            tray.ContextMenuStrip.Dispose();
            tray.Dispose();
            appIcon.Dispose();
        }
    }
}
