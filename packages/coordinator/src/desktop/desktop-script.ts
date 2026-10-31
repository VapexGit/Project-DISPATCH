export const requestVariable = "DISPATCH_DESKTOP_REQUEST";

const nativeSource = String.raw`
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class Native {
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] struct MouseInput { public int X, Y; public uint Data, Flags, Time; public IntPtr Extra; }
  [StructLayout(LayoutKind.Sequential)] struct KeyInput { public ushort Key, Scan; public uint Flags, Time; public IntPtr Extra; }
  [StructLayout(LayoutKind.Explicit)] struct InputData { [FieldOffset(0)] public MouseInput Mouse; [FieldOffset(0)] public KeyInput Keyboard; }
  [StructLayout(LayoutKind.Sequential)] struct Input { public uint Type; public InputData Data; }

  public class Window {
    public IntPtr Handle; public string Title; public int X, Y, Width, Height; public bool Minimized, Focused;
  }

  delegate bool WindowVisitor(IntPtr handle, IntPtr state);

  [DllImport("user32.dll")] static extern bool EnumWindows(WindowVisitor visitor, IntPtr state);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr handle);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr handle);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr handle, StringBuilder text, int size);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr handle, out Rect rect);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr handle);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr handle, int command);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint count, Input[] inputs, int size);

  public static void UseRealPixels() { SetProcessDPIAware(); }

  public static List<Window> Windows() {
    var found = new List<Window>();
    var focused = GetForegroundWindow();
    EnumWindows((handle, state) => {
      if (!IsWindowVisible(handle)) return true;
      var title = new StringBuilder(512);
      if (GetWindowText(handle, title, title.Capacity) == 0) return true;
      Rect rect;
      GetWindowRect(handle, out rect);
      found.Add(new Window {
        Handle = handle, Title = title.ToString(), X = rect.Left, Y = rect.Top,
        Width = rect.Right - rect.Left, Height = rect.Bottom - rect.Top,
        Minimized = IsIconic(handle), Focused = handle == focused,
      });
      return true;
    }, IntPtr.Zero);
    return found;
  }

  public static bool Focus(Window window) {
    if (window.Minimized) ShowWindow(window.Handle, 9);
    PressKeys(new[] { 0x12 });
    return SetForegroundWindow(window.Handle);
  }

  static void Send(Input[] inputs) {
    if (SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(Input))) != inputs.Length) {
      throw new InvalidOperationException("Windows refused the input. An elevated window may have focus.");
    }
  }

  static Input MouseEvent(uint flags, uint data) {
    var input = new Input { Type = 0 };
    input.Data.Mouse.Flags = flags;
    input.Data.Mouse.Data = data;
    return input;
  }

  public static void MoveTo(int x, int y) { SetCursorPos(x, y); Thread.Sleep(30); }

  public static void Button(uint down, uint up, int presses) {
    for (var press = 0; press < presses; press++) {
      Send(new[] { MouseEvent(down, 0), MouseEvent(up, 0) });
      Thread.Sleep(40);
    }
  }

  public static void Drag(int toX, int toY) {
    Send(new[] { MouseEvent(2, 0) });
    Thread.Sleep(60);
    MoveTo(toX, toY);
    Thread.Sleep(60);
    Send(new[] { MouseEvent(4, 0) });
  }

  public static void Wheel(int notches) {
    Send(new[] { MouseEvent(0x0800, unchecked((uint)(notches * 120))) });
  }

  static Input KeyEvent(ushort key, ushort scan, uint flags) {
    var input = new Input { Type = 1 };
    input.Data.Keyboard.Key = key;
    input.Data.Keyboard.Scan = scan;
    input.Data.Keyboard.Flags = flags;
    return input;
  }

  static uint ExtendedFlag(int key) {
    return (key >= 0x21 && key <= 0x28) || key == 0x2D || key == 0x2E || key == 0x5B ? 1u : 0u;
  }

  public static void PressKeys(int[] keys) {
    var inputs = new List<Input>();
    foreach (var key in keys) inputs.Add(KeyEvent((ushort)key, 0, ExtendedFlag(key)));
    for (var index = keys.Length - 1; index >= 0; index--) inputs.Add(KeyEvent((ushort)keys[index], 0, ExtendedFlag(keys[index]) | 2));
    Send(inputs.ToArray());
  }

  public static void Type(string text) {
    foreach (var character in text.Replace("\r\n", "\n")) {
      if (character == '\n') PressKeys(new[] { 0x0D });
      else if (character == '\t') PressKeys(new[] { 0x09 });
      else Send(new[] { KeyEvent(0, character, 4), KeyEvent(0, character, 4 | 2) });
    }
  }
}
`;

export const desktopScript = String.raw`
$ErrorActionPreference = 'Stop'
trap { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$request = [Environment]::GetEnvironmentVariable('${requestVariable}') | ConvertFrom-Json
Add-Type -TypeDefinition @'
${nativeSource}
'@
[Native]::UseRealPixels()
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms

function Find-Window([string] $title) {
  $match = [Native]::Windows() | Where-Object { $_.Title.IndexOf($title, [StringComparison]::OrdinalIgnoreCase) -ge 0 } | Select-Object -First 1
  if (-not $match) { throw "No window title contains '$title'" }
  $match
}

function Describe-Window($window) {
  [ordered]@{ title = $window.Title; x = $window.X; y = $window.Y; width = $window.Width; height = $window.Height; minimized = $window.Minimized; focused = $window.Focused }
}

function Capture-Screen {
  if ($request.window) {
    $window = Find-Window $request.window
    if ($window.Minimized) { throw "Window '$($window.Title)' is minimized. Call focus_window first." }
    $bounds = New-Object System.Drawing.Rectangle $window.X, $window.Y, $window.Width, $window.Height
  } else {
    $bounds = [System.Windows.Forms.SystemInformation]::VirtualScreen
  }
  $full = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
  $graphics = [System.Drawing.Graphics]::FromImage($full)
  $graphics.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
  $graphics.Dispose()
  $scale = [Math]::Min([double] 1, [double] $request.maxEdge / [Math]::Max($bounds.Width, $bounds.Height))
  $imageWidth = [int][Math]::Round($bounds.Width * $scale)
  $imageHeight = [int][Math]::Round($bounds.Height * $scale)
  $image = New-Object System.Drawing.Bitmap $imageWidth, $imageHeight
  $painter = [System.Drawing.Graphics]::FromImage($image)
  $painter.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $painter.DrawImage($full, 0, 0, $imageWidth, $imageHeight)
  $painter.Dispose()
  $full.Dispose()
  $image.Save($request.path, [System.Drawing.Imaging.ImageFormat]::Png)
  $image.Dispose()
  [ordered]@{ path = $request.path; originX = $bounds.X; originY = $bounds.Y; width = $bounds.Width; height = $bounds.Height; imageWidth = $imageWidth; imageHeight = $imageHeight }
}

function Use-Mouse {
  [Native]::MoveTo($request.x, $request.y)
  switch ($request.mouse) {
    'click' { [Native]::Button(2, 4, 1) }
    'double_click' { [Native]::Button(2, 4, 2) }
    'right_click' { [Native]::Button(8, 16, 1) }
    'middle_click' { [Native]::Button(32, 64, 1) }
    'drag' { [Native]::Drag($request.toX, $request.toY) }
    'scroll' { [Native]::Wheel($request.scroll) }
  }
  @{ done = $true }
}

function Use-Keyboard {
  if ($request.keys) { [Native]::PressKeys([int[]] $request.keys) } else { [Native]::Type($request.text) }
  @{ done = $true }
}

$result = switch ($request.action) {
  'screenshot' { Capture-Screen }
  'windows' { ,@([Native]::Windows() | ForEach-Object { Describe-Window $_ }) }
  'focus' {
    $window = Find-Window $request.title
    if (-not [Native]::Focus($window)) { throw "Windows would not bring '$($window.Title)' to the front" }
    Describe-Window (Find-Window $request.title)
  }
  'mouse' { Use-Mouse }
  'keyboard' { Use-Keyboard }
}
ConvertTo-Json -InputObject $result -Compress -Depth 4
`;
