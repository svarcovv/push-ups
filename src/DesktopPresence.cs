using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Threading;

namespace PushUps
{
    internal sealed class DesktopPresence : IDisposable
    {
        private const uint ForegroundEvent = 0x0003;
        private const uint NextWindow = 2;
        private const uint PreviousWindow = 3;
        private const int ExtendedStyle = -20;
        private const int Topmost = 0x0008;
        private const int ToolWindow = 0x0080;
        private const int DwmCloaked = 14;
        private const uint KeepGeometryAndFocus = 0x0001 | 0x0002 | 0x0010 | 0x0200;
        private readonly uint processId = (uint)Process.GetCurrentProcess().Id;
        private readonly WinEventCallback callback;
        private readonly Action<bool> onChanged;
        private readonly DispatcherTimer reconcile;
        private readonly IntPtr hook;
        private bool onDesktop;

        public DesktopPresence(Action<bool> onChanged, bool watchDesktop)
        {
            this.onChanged = onChanged;
            callback = OnForegroundChanged;
            if (watchDesktop) hook = SetWinEventHook(ForegroundEvent, ForegroundEvent, IntPtr.Zero, callback, 0, 0, 0);

            // Minimization and the Show Desktop button can change the visible stack without changing focus.
            reconcile = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(150) };
            reconcile.Tick += delegate { Refresh(); };
            if (watchDesktop) reconcile.Start();
        }

        public void Refresh()
        {
            IntPtr foreground = GetForegroundWindow();
            uint owner;
            GetWindowThreadProcessId(foreground, out owner);
            if (foreground != IntPtr.Zero && owner == processId)
                return;

            bool desktopIsActive = FindActiveDesktop(foreground, owner, processId) != IntPtr.Zero;
            // Reconcile on every tick, even when Explorer minimized the island without a focus change.

            onDesktop = desktopIsActive;
            onChanged(onDesktop);
        }

        public bool IsActive()
        {
            IntPtr foreground = GetForegroundWindow();
            uint owner;
            GetWindowThreadProcessId(foreground, out owner);
            return foreground != IntPtr.Zero && owner == processId
                ? onDesktop
                : FindActiveDesktop(foreground, owner, processId) != IntPtr.Zero;
        }

        public void PlaceAboveDesktop(IntPtr island)
        {
            IntPtr foreground = GetForegroundWindow();
            uint owner;
            GetWindowThreadProcessId(foreground, out owner);
            IntPtr desktop = FindActiveDesktop(foreground, owner, processId);
            if (desktop == IntPtr.Zero)
                return;

            if (desktop == island) return;
            // Stay below visible application windows when only part of the desktop is exposed.
            IntPtr anchor = GetWindow(desktop, PreviousWindow);
            int limit = 512;
            while (anchor != IntPtr.Zero && --limit > 0)
            {
                GetWindowThreadProcessId(anchor, out owner);
                if (owner != processId && IsDrawn(anchor) && !IsDesktop(anchor, owner) && !IsTaskbar(anchor)
                    && (GetWindowLong(anchor, ExtendedStyle) & Topmost) == 0)
                    break;

                anchor = GetWindow(anchor, PreviousWindow);
            }

            SetWindowPos(island, anchor, 0, 0, 0, 0, KeepGeometryAndFocus);
        }

        private static IntPtr FindActiveDesktop(IntPtr foreground, uint owner, uint processId)
        {
            if (GetShellWindow() == IntPtr.Zero) return IntPtr.Zero;
            if (IsDesktop(foreground, owner))
                return foreground;

            if (IsDrawn(foreground) && !IsTaskbar(foreground))
                return IntPtr.Zero;

            // When the taskbar retains focus, the window stack tells us whether the desktop is exposed.
            int limit = 512;
            for (IntPtr window = GetTopWindow(IntPtr.Zero); window != IntPtr.Zero && --limit > 0; window = GetWindow(window, NextWindow))
            {
                if (!IsDrawn(window))
                    continue;

                uint windowOwner;
                GetWindowThreadProcessId(window, out windowOwner);
                if (IsDesktop(window, windowOwner))
                    return window;

                if (windowOwner != processId && !IsTaskbar(window)
                    && (GetWindowLong(window, ExtendedStyle) & ToolWindow) == 0)
                    return IntPtr.Zero;
            }

            return IntPtr.Zero;
        }

        private static bool IsDrawn(IntPtr window)
        {
            int cloaked;
            return window != IntPtr.Zero && IsWindowVisible(window) && !IsIconic(window)
                && (DwmGetWindowAttribute(window, DwmCloaked, out cloaked, sizeof(int)) != 0 || cloaked == 0);
        }

        private static bool IsTaskbar(IntPtr window)
        {
            string name = WindowClass(window);
            return name == "Shell_TrayWnd" || name == "Shell_SecondaryTrayWnd";
        }

        private static bool IsDesktop(IntPtr foreground, uint owner)
        {
            if (foreground == IntPtr.Zero)
                return false;

            IntPtr shell = GetShellWindow();
            if (foreground == shell)
                return true;

            uint shellOwner;
            GetWindowThreadProcessId(shell, out shellOwner);
            if (owner == 0 || owner != shellOwner)
                return false;

            string name = WindowClass(foreground);
            return name == "WorkerW" || name == "Progman";
        }

        private static string WindowClass(IntPtr window)
        {
            var name = new StringBuilder(32);
            GetClassName(window, name, name.Capacity);
            return name.ToString();
        }

        private void OnForegroundChanged(IntPtr hook, uint type, IntPtr window,
            int objectId, int childId, uint eventThread, uint time)
        {
            Refresh();
        }

        public void Dispose()
        {
            if (hook != IntPtr.Zero)
                UnhookWinEvent(hook);
            reconcile.Stop();
        }

        private delegate void WinEventCallback(IntPtr hook, uint type, IntPtr window,
            int objectId, int childId, uint eventThread, uint time);

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        private static extern IntPtr GetShellWindow();

        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr window, out uint owner);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetClassName(IntPtr window, StringBuilder className, int length);

        [DllImport("user32.dll")]
        private static extern IntPtr GetWindow(IntPtr window, uint command);

        [DllImport("user32.dll")]
        private static extern IntPtr GetTopWindow(IntPtr window);

        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr window);

        [DllImport("user32.dll")]
        private static extern bool IsIconic(IntPtr window);

        [DllImport("user32.dll", EntryPoint = "GetWindowLongW")]
        private static extern int GetWindowLong(IntPtr window, int index);

        [DllImport("user32.dll")]
        private static extern bool SetWindowPos(IntPtr window, IntPtr insertAfter,
            int x, int y, int width, int height, uint flags);

        [DllImport("user32.dll")]
        private static extern IntPtr SetWinEventHook(uint firstEvent, uint lastEvent, IntPtr module,
            WinEventCallback callback, uint process, uint thread, uint flags);

        [DllImport("user32.dll")]
        private static extern bool UnhookWinEvent(IntPtr hook);

        [DllImport("dwmapi.dll")]
        private static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out int value, int size);
    }
}
