using System;
using System.ComponentModel;
using System.Globalization;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Threading;

namespace PushUps
{
    public partial class IslandWindow : Window
    {
        private readonly CounterStore store;
        private readonly DesktopPresence desktop;
        private readonly DispatcherTimer arrival;
        private int version, settle;
        private bool wantsDesktop, entering, closing;
        private bool animate = true;
        private double HiddenOffset { get { return -(Island.Height + Island.Margin.Top + 2); } }

        internal IslandWindow(CounterStore store, bool watchDesktop = true)
        {
            this.store = store;
            InitializeComponent();
            IslandSlide.Y = HiddenOffset;
            try { animate = IslandPreferences.ReadAnimation(); }
            catch (Exception) { AnimationItem.IsEnabled = false; }
            StartTray();
            CountReadout.ToolTipOpening += delegate { UpdateReadout(); };
            UpdateReadout();
            SystemParameters.StaticPropertyChanged += ParametersChanged;
            arrival = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(55) };
            arrival.Tick += OnArrival;
            desktop = new DesktopPresence(Reconcile, watchDesktop);
            if (watchDesktop) Dispatcher.BeginInvoke(DispatcherPriority.Loaded, new Action(desktop.Refresh));
        }

        private void UpdateReadout()
        {
            long total = store.Total;
            CountReadout.Text = club.Goal > 0 ? club.Today + " / " + club.Goal : total.ToString("N0", CultureInfo.GetCultureInfo("ru-RU"));
            SubtractButton.IsEnabled = total > 0;
            AddButton.IsEnabled = total < long.MaxValue;
            int reps = store.OpenReps(DateTime.Now);
            CountReadout.ToolTip = "Всего " + total + " · Сегодня " + club.Today + (club.Goal > 0 ? " из " + club.Goal : "")
                + (reps > 0 ? "\nТекущий подход · " + reps + ". Завершить можно правой кнопкой." : "");
            tray.Text = club.Goal > 0 ? "push-ups · Сегодня " + club.Today + " / " + club.Goal : "push-ups · Всего " + total;
        }

        private void Adjust(bool add)
        {
            try
            {
                if (add) store.Add(1, DateTime.Now, true);
                else store.Subtract();
                UpdateReadout();
            }
            catch (Exception ex) { Notify("Не удалось сохранить счёт", ex.Message); }
        }
        private void Add(object sender, RoutedEventArgs e) { Adjust(true); }
        private void Subtract(object sender, RoutedEventArgs e) { Adjust(false); }

        private void FinishSet(object sender, RoutedEventArgs e)
        {
            try { store.FinishSet(DateTime.Now); UpdateReadout(); }
            catch (Exception ex) { Notify("Не удалось завершить подход", ex.Message); }
        }

        private void PositionIsland(object sender, RoutedEventArgs e) { PositionIsland(); }
        private void PositionIsland()
        {
            Rect area = SystemParameters.WorkArea;
            Left = area.Left + (area.Width - ActualWidth) / 2;
            Top = area.Top;
        }

        private void ParametersChanged(object sender, PropertyChangedEventArgs e)
        {
            if (e.PropertyName == "WorkArea") PositionIsland();
        }

        // Reconcile desired and actual state, without restarting an animation on each tick.
        private void Reconcile(bool visible)
        {
            if (closing) return;
            if (visible)
            {
                wantsDesktop = true;
                if (!entering || !IsVisible || WindowState == WindowState.Minimized)
                {
                    if (!arrival.IsEnabled) arrival.Start();
                }
                else if (settle > 0 && (--settle == 0 || settle == 6))
                    desktop.PlaceAboveDesktop(new WindowInteropHelper(this).Handle);
                return;
            }
            arrival.Stop();
            wantsDesktop = false;
            if (entering) AnimateIsland(false);
        }

        private void OnArrival(object sender, EventArgs e)
        {
            arrival.Stop();
            if (!closing && wantsDesktop && desktop.IsActive()) AnimateIsland(true);
        }

        private void AnimateIsland(bool show)
        {
            int generation = ++version;
            entering = show;
            Island.IsHitTestVisible = show;
            if (!show) Island.ContextMenu.IsOpen = false;
            bool fresh = !IsVisible || WindowState == WindowState.Minimized;
            double from = fresh ? HiddenOffset : IslandSlide.Y;
            // Do not retain a HoldEnd clock. Reverse from the currently displayed position.
            IslandSlide.BeginAnimation(TranslateTransform.YProperty, null);
            IslandSlide.Y = from;
            if (show)
            {
                Topmost = false;
                if (WindowState != WindowState.Normal) WindowState = WindowState.Normal;
                PositionIsland();
                if (!IsVisible) Show();
                desktop.PlaceAboveDesktop(new WindowInteropHelper(this).Handle);
                settle = 9;
            }
            else if (animate && !fresh) Topmost = true;

            double target = show ? 0 : HiddenOffset;
            Action finish = delegate {
                if (closing || version != generation) return;
                IslandSlide.BeginAnimation(TranslateTransform.YProperty, null);
                IslandSlide.Y = target;
                if (!show) { Hide(); Topmost = false; }
            };
            if (!animate || Math.Abs(target - from) < 0.1) { finish(); return; }

            Action start = delegate {
                if (closing || version != generation) return;
                var motion = new DoubleAnimation(from, target, TimeSpan.FromMilliseconds(show ? 280 : 160))
                {
                    EasingFunction = show ? (IEasingFunction)new BackEase { Amplitude = 0.28, EasingMode = EasingMode.EaseOut }
                        : new QuadraticEase { EasingMode = EasingMode.EaseOut }
                };
                motion.Completed += delegate { finish(); };
                IslandSlide.BeginAnimation(TranslateTransform.YProperty, motion, HandoffBehavior.SnapshotAndReplace);
            };
            if (show && fresh) Dispatcher.BeginInvoke(DispatcherPriority.Loaded, start);
            else start();
        }

        private void OnClosed(object sender, EventArgs e)
        {
            closing = true;
            version++;
            arrival.Stop();
            desktop.Dispose();
            StopTray();
            SystemParameters.StaticPropertyChanged -= ParametersChanged;
        }
    }
}
