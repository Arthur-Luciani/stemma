// Ícone do Stemma na bandeja do Windows (F5b, ADR 0014). O Stemma em si é o serviço;
// este app só mostra o estado e dá atalhos: abrir, QR para o celular, parar/iniciar, sair.
// Sair fecha só o ícone (o serviço continua), como no Tailscale.
//
// Compilado pelo installer\build.ps1 com o csc do .NET Framework 4 (C# 5: sem interpolação
// de string, sem "?."), com o Stemma.manifest (DPI por monitor). Uso:
//   Stemma.exe --root C:\stemma --service stemma [--open] [--qr]
//   --open: abre o navegador (atalho do Menu Iniciar); --qr: abre a janela "Abrir no celular".
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.ServiceProcess;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace Stemma
{
    internal static class Program
    {
        [STAThread]
        private static int Main(string[] args)
        {
            string root = @"C:\stemma";
            string service = "stemma";
            bool open = false;
            bool qr = false;
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--root" && i + 1 < args.Length) root = args[i + 1];
                if (args[i] == "--service" && i + 1 < args.Length) service = args[i + 1];
                if (args[i] == "--open") open = true;
                if (args[i] == "--qr") qr = true;
            }

            bool created;
            using (var mutex = new Mutex(true, @"Local\StemmaTray-" + service, out created))
            {
                // --open (atalho do Menu Iniciar): abre o navegador; no login só aparece o ícone.
                if (open || !created) TrayContext.OpenUrl(TrayContext.ReadUrl(root));
                if (!created) return 0;
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                var context = new TrayContext(root, service);
                if (qr) context.ShowQr();
                Application.Run(context);
            }
            return 0;
        }
    }

    /// <summary>
    /// Cores da direção Impresso (tokens de frontend/src/styles/tokens.css): papel creme e tinta
    /// preta; no escuro, o negativo. O tema segue o dos aplicativos do Windows, como o
    /// "Automático" do app, e é relido toda vez que o menu ou a janela do QR abrem.
    /// </summary>
    internal static class Theme
    {
        public static bool Dark { get; private set; }

        public static void Refresh()
        {
            try
            {
                using (var key = Registry.CurrentUser.OpenSubKey(
                    @"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"))
                {
                    object light = key == null ? null : key.GetValue("AppsUseLightTheme");
                    Dark = light is int && (int)light == 0;
                }
            }
            // Nada aqui pode derrubar o ícone: sem ler o registro, fica no claro.
            catch (Exception) { Dark = false; }
        }

        private static Color Pick(string light, string dark)
        {
            return ColorTranslator.FromHtml(Dark ? dark : light);
        }

        /// <summary>Fundo (--bg).</summary>
        public static Color Bg { get { return Pick("#f6f1e4", "#14130f"); } }
        /// <summary>Papel (--paper): o menu.</summary>
        public static Color Paper { get { return Pick("#fffdf7", "#1f1d18"); } }
        /// <summary>Tinta (--ink): texto, bordas e o item escolhido (tinta cheia).</summary>
        public static Color Ink { get { return Pick("#14130f", "#f3ecdc"); } }
        /// <summary>Texto sobre tinta cheia (--on-ink = --bg).</summary>
        public static Color OnInk { get { return Bg; } }
        public static Color Muted { get { return Pick("#57524a", "#b3ac9e"); } }
        /// <summary>Moldura deslocada (--offset, a cor da Bateria).</summary>
        public static Color Offset { get { return Pick("#d0602f", "#e07a4f"); } }
        public static Color Good { get { return Pick("#1b6b4f", "#7fd1ae"); } }
        public static Color Warn { get { return Pick("#8a5a00", "#e2b878"); } }
        /// <summary>QR: sempre escuro sobre claro (--qr-dark/--qr-light), nos dois temas.</summary>
        public static readonly Color QrDark = ColorTranslator.FromHtml("#14130f");
        public static readonly Color QrLight = ColorTranslator.FromHtml("#fffdf7");

        public static Font Ui(float size, FontStyle style)
        {
            return new Font("Segoe UI", size, style, GraphicsUnit.Point);
        }

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);

        /// <summary>Barra de título no tema e cantos retos, como o Impresso (Windows 11; ignorado nos anteriores).</summary>
        public static void StyleWindow(IntPtr handle)
        {
            try
            {
                int dark = Dark ? 1 : 0;
                DwmSetWindowAttribute(handle, 20, ref dark, 4); // DWMWA_USE_IMMERSIVE_DARK_MODE
                int corner = 1; // DWMWCP_DONOTROUND
                DwmSetWindowAttribute(handle, 33, ref corner, 4); // DWMWA_WINDOW_CORNER_PREFERENCE
            }
            catch (DllNotFoundException) { }
            catch (EntryPointNotFoundException) { }
        }
    }

    /// <summary>Menu no Impresso: papel, borda e divisórias de tinta; o item escolhido em tinta cheia.</summary>
    internal sealed class ImpressoColors : ProfessionalColorTable
    {
        public override Color ToolStripDropDownBackground { get { return Theme.Paper; } }
        public override Color ImageMarginGradientBegin { get { return Theme.Paper; } }
        public override Color ImageMarginGradientMiddle { get { return Theme.Paper; } }
        public override Color ImageMarginGradientEnd { get { return Theme.Paper; } }
        public override Color MenuBorder { get { return Theme.Ink; } }
        public override Color MenuItemBorder { get { return Theme.Ink; } }
        public override Color MenuItemSelected { get { return Theme.Ink; } }
        public override Color MenuItemSelectedGradientBegin { get { return Theme.Ink; } }
        public override Color MenuItemSelectedGradientEnd { get { return Theme.Ink; } }
        public override Color SeparatorDark { get { return Theme.Ink; } }
        public override Color SeparatorLight { get { return Theme.Ink; } }
    }

    internal sealed class ImpressoRenderer : ToolStripProfessionalRenderer
    {
        public ImpressoRenderer() : base(new ImpressoColors()) { RoundedEdges = false; }

        protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs e)
        {
            if (!e.Item.Enabled) e.TextColor = Theme.Muted;
            else e.TextColor = e.Item.Selected || e.Item.Pressed ? Theme.OnInk : Theme.Ink;
            base.OnRenderItemText(e);
        }

        protected override void OnRenderSeparator(ToolStripSeparatorRenderEventArgs e)
        {
            int y = e.Item.Height / 2;
            using (var pen = new Pen(Theme.Ink, 2))
            {
                e.Graphics.DrawLine(pen, 8, y, e.Item.Width - 8, y);
            }
        }

        /// <summary>Borda de tinta de 3px, cantos retos.</summary>
        protected override void OnRenderToolStripBorder(ToolStripRenderEventArgs e)
        {
            using (var pen = new Pen(Theme.Ink, 3))
            {
                pen.Alignment = PenAlignment.Inset;
                e.Graphics.DrawRectangle(pen, 0, 0, e.ToolStrip.Width - 1, e.ToolStrip.Height - 1);
            }
        }
    }

    internal sealed class TrayContext : ApplicationContext
    {
        private readonly string root;
        private readonly string serviceId;
        private readonly string setupDir;
        private readonly NotifyIcon icon;
        private readonly ContextMenuStrip menu;
        private readonly ToolStripMenuItem header;
        private readonly ToolStripMenuItem startStop;
        private readonly System.Windows.Forms.Timer timer;
        private Icon iconOn;
        private Icon iconOff;
        private Form qrForm;
        private bool running;
        private string lastState;

        public TrayContext(string root, string serviceId)
        {
            Theme.Refresh();
            this.root = root;
            this.serviceId = serviceId;
            setupDir = Path.Combine(root, "setup");
            LoadIcons();

            header = new ToolStripMenuItem("Stemma") { Enabled = false };
            var open = new ToolStripMenuItem("Abrir o Stemma", null, delegate { OpenUrl(ReadUrl(root)); });
            var phone = new ToolStripMenuItem("Abrir no celular…", null, delegate { ShowQr(); });
            startStop = new ToolStripMenuItem("Parar o Stemma", null, delegate { ToggleService(); });
            var quit = new ToolStripMenuItem("Sair (o Stemma continua no ar)", null, delegate { Quit(); });

            menu = new ContextMenuStrip
            {
                Renderer = new ImpressoRenderer(),
                ShowImageMargin = true,
                Font = Theme.Ui(10f, FontStyle.Regular),
                Padding = new Padding(4, 6, 4, 6)
            };
            menu.Items.AddRange(new ToolStripItem[] {
                header, new ToolStripSeparator(), open, phone, new ToolStripSeparator(), startStop, quit
            });
            foreach (ToolStripItem item in menu.Items)
            {
                if (!(item is ToolStripSeparator)) item.Padding = new Padding(4, 5, 12, 5);
            }
            open.Font = Theme.Ui(10f, FontStyle.Bold);
            header.Font = Theme.Ui(9f, FontStyle.Regular);
            menu.HandleCreated += delegate { Theme.StyleWindow(menu.Handle); };
            // O tema do Windows pode ter mudado desde a última vez: relê ao abrir.
            menu.Opening += delegate
            {
                Theme.Refresh();
                if (menu.IsHandleCreated) Theme.StyleWindow(menu.Handle);
                // Redesenha o ponto de estado nas cores do tema atual.
                Refresh();
            };

            icon = new NotifyIcon
            {
                Icon = iconOff,
                Text = "Stemma",
                ContextMenuStrip = menu,
                Visible = true
            };
            icon.MouseClick += delegate (object s, MouseEventArgs e)
            {
                if (e.Button == MouseButtons.Left) OpenUrl(ReadUrl(root));
            };

            timer = new System.Windows.Forms.Timer { Interval = 5000 };
            timer.Tick += delegate { Refresh(); };
            timer.Start();
            Refresh();
        }

        // --- estado ------------------------------------------------------------------

        private void Refresh()
        {
            // Síncrono: o /health é local (porta fechada recusa na hora; timeout curto).
            // Nada aqui pode derrubar o ícone: um erro inesperado conta como "sem resposta".
            string status = null;
            string version = null;
            try
            {
                status = ServiceStatus();
                version = status == "Running" ? HealthVersion() : null;
            }
            catch (Exception) { version = null; }
            Apply(status, version);
        }

        private void Apply(string status, string version)
        {
            string text;
            Color dot;
            if (status == null)
            {
                running = false;
                text = "não instalado";
                dot = Theme.Muted;
            }
            else if (status == "Running" && version != null)
            {
                running = true;
                text = "no ar · v" + version;
                dot = Theme.Good;
            }
            else if (status == "Running" || status == "StartPending")
            {
                running = true;
                text = "iniciando…";
                dot = Theme.Warn;
            }
            else
            {
                running = false;
                text = status == "StopPending" ? "parando…" : "parado";
                dot = Theme.Muted;
            }
            string state = text + dot.ToArgb();
            if (state == lastState) return;
            lastState = state;

            header.Text = "Stemma: " + text;
            Image previous = header.Image;
            header.Image = Dot(dot);
            if (previous != null) previous.Dispose();
            icon.Text = Truncate("Stemma: " + text, 63);
            icon.Icon = running && version != null ? iconOn : iconOff;
            startStop.Text = running ? "Parar o Stemma" : "Iniciar o Stemma";
            startStop.Enabled = status != null;
        }

        private string ServiceStatus()
        {
            try
            {
                using (var controller = new ServiceController(serviceId))
                {
                    return controller.Status.ToString();
                }
            }
            catch (InvalidOperationException) { return null; }
        }

        private string HealthVersion()
        {
            try
            {
                var request = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + ReadPort() + "/health");
                request.Timeout = 1500;
                request.Proxy = null;
                using (var response = request.GetResponse())
                using (var reader = new StreamReader(response.GetResponseStream()))
                {
                    Match match = Regex.Match(reader.ReadToEnd(), "\"version\"\\s*:\\s*\"([^\"]+)\"");
                    return match.Success ? match.Groups[1].Value : null;
                }
            }
            catch (WebException) { return null; }
            catch (IOException) { return null; }
            catch (UriFormatException) { return null; } // PORT inválido no .env
        }

        private string ReadPort()
        {
            int port;
            foreach (string line in ReadLines(Path.Combine(root, ".env")))
            {
                string trimmed = line.Trim();
                if (trimmed.StartsWith("PORT=") && int.TryParse(trimmed.Substring(5).Trim().Trim('"', '\''), out port))
                {
                    return port.ToString();
                }
            }
            return "8000";
        }

        /// <summary>Linhas de um arquivo, ou nenhuma se ele não existe ou não pode ser lido.</summary>
        private static string[] ReadLines(string file)
        {
            try { return File.Exists(file) ? File.ReadAllLines(file) : new string[0]; }
            catch (IOException) { return new string[0]; }
            catch (UnauthorizedAccessException) { return new string[0]; }
        }

        // --- ações -------------------------------------------------------------------

        internal static string ReadUrl(string root)
        {
            // Gravado pelo instalador (Stemma.url): https://<pc>.<tailnet>.ts.net ou o local.
            foreach (string line in ReadLines(Path.Combine(Path.Combine(root, "setup"), "Stemma.url")))
            {
                if (line.StartsWith("URL=")) return line.Substring(4).Trim();
            }
            return "http://127.0.0.1:8000";
        }

        internal static void OpenUrl(string url)
        {
            try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); }
            catch (System.ComponentModel.Win32Exception) { }
        }

        private void ToggleService()
        {
            // O motor pede administrador (UAC) sozinho e mostra o aviso no fim.
            string script = Path.Combine(Path.Combine(setupDir, "engine"), "setup.ps1");
            string mode = running ? "Stop" : "Start";
            var info = new ProcessStartInfo("powershell.exe",
                "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"" + script + "\" -Mode " + mode +
                " -Root \"" + root + "\" -ServiceId \"" + serviceId + "\"")
            {
                UseShellExecute = false,
                CreateNoWindow = true
            };
            try { Process.Start(info); }
            catch (System.ComponentModel.Win32Exception) { }
        }

        internal void ShowQr()
        {
            Theme.Refresh();
            if (qrForm != null && !qrForm.IsDisposed)
            {
                // Aberta noutro tema: recria nas cores de agora.
                if (((QrForm)qrForm).Dark == Theme.Dark)
                {
                    qrForm.Activate();
                    return;
                }
                qrForm.Close();
            }
            qrForm = new QrForm(ReadUrl(root), Path.Combine(setupDir, "qr.bmp"), iconOn);
            qrForm.Show();
            qrForm.Activate();
        }

        private void Quit()
        {
            timer.Stop();
            icon.Visible = false;
            icon.Dispose();
            ExitThread();
        }

        // --- ícone -------------------------------------------------------------------

        private void LoadIcons()
        {
            // O .ico tem 16–256 px; com o manifesto de DPI, SmallIconSize já vem na escala da tela.
            string file = Path.Combine(setupDir, "stemma.ico");
            try
            {
                iconOn = File.Exists(file)
                    ? new Icon(file, SystemInformation.SmallIconSize)
                    : Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch (ArgumentException) { iconOn = SystemIcons.Application; }
            iconOff = MakeGray(iconOn);
        }

        private static Icon MakeGray(Icon source)
        {
            // Parado/iniciando: o mesmo ícone em cinza, meio transparente.
            using (Bitmap color = source.ToBitmap())
            {
                var gray = new Bitmap(color.Width, color.Height);
                for (int y = 0; y < color.Height; y++)
                {
                    for (int x = 0; x < color.Width; x++)
                    {
                        Color c = color.GetPixel(x, y);
                        int l = (int)(c.R * 0.3 + c.G * 0.59 + c.B * 0.11);
                        gray.SetPixel(x, y, Color.FromArgb(c.A * 3 / 5, l, l, l));
                    }
                }
                return Icon.FromHandle(gray.GetHicon());
            }
        }

        private static Image Dot(Color color)
        {
            int size = SystemInformation.SmallIconSize.Width;
            var bitmap = new Bitmap(size, size);
            using (Graphics g = Graphics.FromImage(bitmap))
            using (var brush = new SolidBrush(color))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                int d = size / 2;
                g.FillEllipse(brush, (size - d) / 2f, (size - d) / 2f, d, d);
            }
            return bitmap;
        }

        private static string Truncate(string text, int max)
        {
            return text.Length <= max ? text : text.Substring(0, max);
        }
    }

    /// <summary>"Abrir no celular": QR do endereço do Tailscale, no Impresso e no tema do Windows.</summary>
    internal sealed class QrForm : Form
    {
        /// <summary>O tema com que a janela foi aberta.</summary>
        public readonly bool Dark;

        public QrForm(string url, string qrPath, Icon appIcon)
        {
            bool https = url.StartsWith("https://");
            Theme.Refresh();
            Dark = Theme.Dark;
            Text = "Abrir no celular";
            Icon = appIcon;
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            MinimizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Theme.Bg;
            ForeColor = Theme.Ink;
            Font = Theme.Ui(10f, FontStyle.Regular);
            AutoScaleMode = AutoScaleMode.Dpi;
            AutoScaleDimensions = new SizeF(96f, 96f);
            AutoSize = true;
            AutoSizeMode = AutoSizeMode.GrowAndShrink;

            var layout = new FlowLayoutPanel
            {
                FlowDirection = FlowDirection.TopDown,
                AutoSize = true,
                AutoSizeMode = AutoSizeMode.GrowAndShrink,
                WrapContents = false,
                BackColor = Theme.Bg,
                Padding = new Padding(24, 20, 24, 24)
            };
            var title = new Label
            {
                AutoSize = true,
                Text = "Abrir no celular",
                // Título em negrito itálico, como os do app; o resto reto.
                Font = Theme.Ui(15f, FontStyle.Bold | FontStyle.Italic),
                ForeColor = Theme.Ink,
                Margin = new Padding(0, 0, 0, 8)
            };
            var hint = new Label
            {
                AutoSize = true,
                MaximumSize = new Size(300, 0),
                Text = https
                    ? "Aponte a câmera do celular para o código ou abra o endereço abaixo. No Chrome, use ⋮ → Instalar app."
                    : "Sem o Tailscale, o Stemma abre só neste PC.",
                Margin = new Padding(0, 0, 0, 16)
            };
            layout.Controls.Add(title);
            layout.Controls.Add(hint);
            if (https && File.Exists(qrPath))
            {
                layout.Controls.Add(new QrView(Image.FromFile(qrPath)) { Margin = new Padding(0, 0, 0, 16) });
            }
            var link = new LinkLabel
            {
                AutoSize = true,
                Text = url,
                Font = new Font("Consolas", 10f, FontStyle.Regular, GraphicsUnit.Point),
                LinkColor = Theme.Ink,
                ActiveLinkColor = Theme.Ink,
                VisitedLinkColor = Theme.Ink,
                LinkBehavior = LinkBehavior.AlwaysUnderline
            };
            link.LinkClicked += delegate { TrayContext.OpenUrl(url); };
            layout.Controls.Add(link);
            Controls.Add(layout);
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            Theme.StyleWindow(Handle);
        }
    }

    /// <summary>
    /// QR ampliado sem borrar (vizinho mais próximo), num cartão claro com borda de tinta e a
    /// moldura deslocada do Impresso (o elemento principal da janela); cantos retos.
    /// </summary>
    internal sealed class QrView : Control
    {
        private const int Stroke = 3;
        private const int Shift = 6;
        private readonly Image image;

        public QrView(Image image)
        {
            this.image = image;
            Size = new Size(260 + Shift, 260 + Shift);
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer |
                ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);
            BackColor = Theme.Bg;
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.None;
            // Borda e moldura acompanham a escala do DPI, como o resto da janela.
            float scale = Math.Min(Width, Height) / (float)(260 + Shift);
            int shift = Math.Max(1, (int)Math.Round(Shift * scale));
            int stroke = Math.Max(1, (int)Math.Round(Stroke * scale));
            int side = Math.Min(Width, Height) - shift;
            var card = new Rectangle(0, 0, side, side);
            // O cartão do QR é igual nos dois temas: tinta escura sobre papel claro.
            using (var frame = new SolidBrush(Theme.Offset))
            using (var paper = new SolidBrush(Theme.QrLight))
            using (var ink = new SolidBrush(Theme.QrDark))
            {
                g.FillRectangle(frame, shift, shift, side, side);
                g.FillRectangle(ink, card);
                g.FillRectangle(paper, Rectangle.Inflate(card, -stroke, -stroke));
            }
            g.InterpolationMode = InterpolationMode.NearestNeighbor;
            g.PixelOffsetMode = PixelOffsetMode.Half;
            int pad = side / 20;
            g.DrawImage(image, new Rectangle(pad, pad, side - 2 * pad, side - 2 * pad));
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) image.Dispose();
            base.Dispose(disposing);
        }
    }
}
