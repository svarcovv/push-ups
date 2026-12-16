using System;
using System.Drawing;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

[assembly: System.Reflection.AssemblyProduct("push-ups")]
[assembly: System.Reflection.AssemblyTitle("Установка push-ups")]
[assembly: System.Reflection.AssemblyVersion("0.3.2.0")]
[assembly: System.Reflection.AssemblyFileVersion("0.3.2.0")]

namespace PushUps.Setup
{
    internal sealed class Setup : Form
    {
        private bool working;
        private static readonly Color Ink = Color.FromArgb(38,37,53);
        private static readonly Color Yellow = Color.FromArgb(255,209,75);

        private Label Caption(string text, int x, int y, int width, int height, float size, FontStyle style)
        {
            var label = new Label { Text = text, AutoEllipsis = true, UseMnemonic = false,
                Location = new Point(x,y), Size = new Size(width,height), BackColor = Color.Transparent,
                Font = new Font("Segoe UI",size,style), ForeColor = Ink };
            Controls.Add(label);
            return label;
        }

        public Setup(Install package)
        {
            Text = "push-ups";
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            StartPosition = FormStartPosition.CenterScreen;
            AutoScaleDimensions = new SizeF(96,96);
            AutoScaleMode = AutoScaleMode.Dpi;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            ClientSize = new Size(486,306);
            BackColor = Color.FromArgb(252,250,242);
            var picture = new PictureBox { Image = Icon.ToBitmap(), SizeMode = PictureBoxSizeMode.Zoom,
                Location = new Point(27,25), Size = new Size(36,36), BackColor = Color.Transparent };
            Controls.Add(picture);
            Caption("push-ups",70,23,180,40,17,FontStyle.Bold);
            var version = IslandUpdate.Version.ToString(3);
            var stamp = Caption(package.Upgrade ? package.Current + "  →  " + version : version,267,32,188,23,10,FontStyle.Bold);
            stamp.TextAlign = ContentAlignment.MiddleRight;
            var title = Caption(package.Upgrade ? "Обновить островок?" : "Установить островок?",25,80,440,44,20,FontStyle.Bold);
            var text = Caption(package.Upgrade ? "Перезапустим островок. Счёт, подходы и настройки останутся на месте." :
                "Считай отжимания с рабочего стола. Чтобы открыть дневник, нажми на график.",28,132,425,57,11,FontStyle.Regular);
            var path = Caption(package.Folder,29,191,425,25,9,FontStyle.Regular);
            path.ForeColor = Color.FromArgb(89,86,100);
            var action = new Button { Text = package.Upgrade ? "Обновить" : "Установить",
                Location = new Point(28,232), Size = new Size(428,48), FlatStyle = FlatStyle.Flat,
                Font = new Font("Segoe UI",12,FontStyle.Bold), ForeColor = Ink, BackColor = Yellow, Cursor = Cursors.Hand };
            action.FlatAppearance.BorderSize = 2;
            action.FlatAppearance.MouseOverBackColor = Color.FromArgb(255,222,108);
            Controls.Add(action);
            AcceptButton = action;
            FormClosing += (s,e) => { if (working) e.Cancel = true; };
            bool done = false;
            action.Click += async delegate {
                if (done) { Close(); return; }
                var name = action.Text;
                working = true;
                action.Enabled = false;
                action.Text = "Проверяю файлы...";
                try
                {
                    await Task.Run(() => package.Run(false));
                    done = true;
                    title.Text = "Островок готов!";
                    stamp.Text = version;
                    text.Text = "Сверни окна с помощью Win + D. Островок будет сверху. Его меню открывается правой кнопкой.";
                    action.Text = "Готово";
                }
                catch (Exception ex)
                {
                    MessageBox.Show(this, ex.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    action.Text = name;
                }
                finally { working = false; action.Enabled = true; }
            };
        }

        [STAThread]
        public static int Main(string[] args)
        {
            bool automatic = Array.IndexOf(args, "--update") >= 0;
            try
            {
                bool single;
                using (var guard = new Mutex(true, @"Local\push-ups.setup." + IslandUpdate.Sid, out single))
                {
                    if (!single) return 2;
                    var package = new Install();
                    if (automatic)
                    {
                        if (!package.Upgrade) return 3;
                        package.Run(Array.IndexOf(args,"--stats") >= 0);
                    }
                    else
                    {
                        Application.EnableVisualStyles();
                        Application.SetCompatibleTextRenderingDefault(false);
                        Application.Run(new Setup(package));
                    }
                }
                return 0;
            }
            catch (Exception e)
            {
                if (automatic) Console.Error.WriteLine(e.Message);
                else MessageBox.Show(e.Message, "push-ups", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return 1;
            }
        }
    }
}
