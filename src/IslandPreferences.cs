using Microsoft.Win32;

namespace PushUps
{
    internal static class IslandPreferences
    {
        private const string KeyPath = @"Software\push-ups";
        private const string ValueName = "AnimateIsland";

        public static bool ReadAnimation()
        {
            // An explicit choice in the old island still wins. The Windows setting can be
            // unavailable during logon and is intentionally independent of this preference.
            foreach (string path in new [] { KeyPath, @"Software\PushupIsland" })
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(path))
                {
                    var value = key == null ? null : key.GetValue(ValueName);
                    if (value is int) return (int)value != 0;
                }
            }
            return true;
        }

        public static void SetAnimation(bool enabled)
        {
            using (RegistryKey key = Registry.CurrentUser.CreateSubKey(KeyPath))
                key.SetValue(ValueName, enabled ? 1 : 0, RegistryValueKind.DWord);
        }
    }
}
