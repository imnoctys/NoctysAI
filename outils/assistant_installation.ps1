# Assistant d'installation de NoctysAI : une vraie fenêtre Windows (WPF), sans navigateur.
#   Bienvenue → Guide → Conditions → Dossier → Modèle → Composants → Options → Résumé → Installation → Terminé
# Le travail est fait par outils/setup_gui.py (même moteur que l'installation en console, testé) :
# cette fenêtre le pilote en local (127.0.0.1, jeton secret) et affiche sa progression.
# Lancé par « Installer NoctysAI.bat » (installation dans le dossier courant) ou par Setup-NoctysAI.exe (-Source = dossier extrait).
param([string]$Source = '', [string]$Zip = '')
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase, System.Windows.Forms

if (-not $Source) { $Source = Split-Path -Parent $PSScriptRoot }
$Source = (Resolve-Path $Source).Path
$Version = (Get-Content (Join-Path $Source 'VERSION') -Raw).Trim()
$TmpDir = Join-Path $env:TEMP 'NoctysAI-assistant'
New-Item -ItemType Directory -Force -Path $TmpDir | Out-Null
$LogFile = Join-Path $TmpDir 'assistant.log'
function Log([string]$m) { try { Add-Content -LiteralPath $LogFile -Value ("[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $m) -Encoding UTF8 } catch {} }
Log "Assistant $Version, source $Source"

# ------------------------------------------------------------------ outils
function Test-Noctys([string]$d) { $d -and (Test-Path -LiteralPath (Join-Path $d 'backend\main.py')) }
function Test-Installed([string]$d) { (Test-Noctys $d) -and (Test-Path -LiteralPath (Join-Path $d 'venv')) }
function Update-PathFromRegistry {
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
    $wl = Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links'
    if (Test-Path $wl) { $env:Path += ';' + $wl }
}
function Find-Python {
    $cands = @(@('python'), @('py', '-3'))
    foreach ($v in '313', '312', '311', '310') { $cands += , @((Join-Path $env:LOCALAPPDATA "Programs\Python\Python$v\python.exe")) }
    foreach ($c in $cands) {
        $exe = $c[0]; $pyArgs = @(); if ($c.Count -gt 1) { $pyArgs = @($c[1..($c.Count - 1)]) }
        if ($exe -like '*\*' -and -not (Test-Path $exe)) { continue }
        try {
            $out = & $exe @pyArgs -c "import sys; print('%d.%d' % sys.version_info[:2]); print(sys.executable)" 2>$null
            if ($LASTEXITCODE -eq 0 -and $out) {
                $lines = @($out)
                if ($lines.Count -ge 2 -and [version]$lines[0].Trim() -ge [version]'3.10') { return $lines[1].Trim() }
            }
        } catch {}
    }
    if (Get-Command uv -ErrorAction SilentlyContinue) {
        try { $p = (& uv python find 3.12 2>$null | Select-Object -First 1); if ($p -and (Test-Path $p.Trim())) { return $p.Trim() } } catch {}
    }
    return $null
}
function Find-Existing {
    $e = ''
    try { $e = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\NoctysAI' -ErrorAction Stop).InstallLocation } catch {}
    if (Test-Installed $e) { return $e }
    try {
        $sh = New-Object -ComObject WScript.Shell
        foreach ($lnk in @((Join-Path ([Environment]::GetFolderPath('Desktop')) 'NoctysAI.lnk'), (Join-Path $env:USERPROFILE 'Desktop\NoctysAI.lnk'),
                           (Join-Path ([Environment]::GetFolderPath('Programs')) 'NoctysAI.lnk'))) {
            if (Test-Path $lnk) { $w = $sh.CreateShortcut($lnk).WorkingDirectory; if (Test-Installed $w) { return $w } }
        }
    } catch {}
    foreach ($c in @((Join-Path $env:LOCALAPPDATA 'Programs\NoctysAI'), 'D:\IA\NoctysAI\NoctysAI')) { if (Test-Installed $c) { return $c } }
    return ''
}
function Clean-Md([string]$t) {
    # Les textes légaux sont en Markdown : on les rend lisibles en texte simple
    $t = $t -replace '\*\*', '' -replace '(?m)^#{1,6}\s*', '' -replace '`', ''
    $t = $t -replace '(?m)^- ', '  •  '
    return $t.Trim()
}
function Read-Doc([string]$rel) { $p = Join-Path $Source $rel; if (Test-Path -LiteralPath $p) { Clean-Md (Get-Content -LiteralPath $p -Raw -Encoding UTF8) } else { '' } }

# ------------------------------------------------------------------ fenêtre
[xml]$xaml = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Installation de NoctysAI" Width="760" Height="560" ResizeMode="CanMinimize"
        WindowStartupLocation="CenterScreen" Background="White" Foreground="#1B1B1F"
        FontFamily="Segoe UI" FontSize="13" UseLayoutRounding="True" TextOptions.TextFormattingMode="Display">
  <Window.Resources>
    <SolidColorBrush x:Key="Dim" Color="#5F5F6B"/>
    <SolidColorBrush x:Key="Line" Color="#DCDCE0"/>
    <Style TargetType="TextBlock"><Setter Property="TextWrapping" Value="Wrap"/></Style>
    <Style x:Key="Big" TargetType="TextBlock"><Setter Property="FontSize" Value="21"/><Setter Property="FontWeight" Value="SemiBold"/><Setter Property="Margin" Value="0,0,0,14"/><Setter Property="TextWrapping" Value="Wrap"/></Style>
    <Style x:Key="Lead" TargetType="TextBlock"><Setter Property="Foreground" Value="{StaticResource Dim}"/><Setter Property="LineHeight" Value="19"/><Setter Property="Margin" Value="0,0,0,12"/><Setter Property="TextWrapping" Value="Wrap"/></Style>
    <Style TargetType="Button"><Setter Property="MinWidth" Value="88"/><Setter Property="Height" Value="26"/><Setter Property="Padding" Value="12,0"/></Style>
    <Style TargetType="CheckBox"><Setter Property="Margin" Value="0,5"/></Style>
    <Style TargetType="RadioButton"><Setter Property="Margin" Value="0,4"/></Style>
    <Style TargetType="ProgressBar"><Setter Property="Height" Value="18"/></Style>
  </Window.Resources>

  <Grid>
    <Grid.RowDefinitions><RowDefinition Height="Auto"/><RowDefinition Height="*"/><RowDefinition Height="Auto"/></Grid.RowDefinitions>
    <Grid.ColumnDefinitions><ColumnDefinition Width="Auto"/><ColumnDefinition Width="*"/></Grid.ColumnDefinitions>

    <!-- Bandeau gauche (Bienvenue, Terminé) -->
    <Border Name="Banner" Grid.Row="0" Grid.RowSpan="2" Grid.Column="0" Width="190">
      <Border.Background>
        <LinearGradientBrush StartPoint="0,0" EndPoint="0,1">
          <GradientStop Color="#2B1E66" Offset="0"/><GradientStop Color="#5B3FD9" Offset="0.65"/><GradientStop Color="#8B6CFF" Offset="1"/>
        </LinearGradientBrush>
      </Border.Background>
      <StackPanel VerticalAlignment="Bottom" Margin="20,0,16,22">
        <Image Name="BannerLogo" Width="84" Height="84" HorizontalAlignment="Left" Margin="0,0,0,14"/>
        <TextBlock Text="NoctysAI" Foreground="White" FontSize="20" FontWeight="SemiBold"/>
        <TextBlock Name="BannerVersion" Foreground="#D9D2FF" FontSize="12" Margin="0,2,0,10"/>
        <TextBlock Foreground="#D9D2FF" FontSize="11" LineHeight="15">Créé avec Claude (Anthropic), prompté par imnoctys.</TextBlock>
      </StackPanel>
    </Border>

    <!-- En-tête (pages intérieures) -->
    <Border Name="Header" Grid.Row="0" Grid.Column="0" Grid.ColumnSpan="2" Background="White" BorderBrush="{StaticResource Line}" BorderThickness="0,0,0,1">
      <Grid Margin="22,12,16,12">
        <StackPanel Margin="0,0,70,0">
          <TextBlock Name="HeaderTitle" FontWeight="SemiBold" FontSize="14"/>
          <TextBlock Name="HeaderSub" Foreground="{StaticResource Dim}" Margin="14,3,0,0"/>
        </StackPanel>
        <Image Name="HeaderLogo" Width="48" Height="48" HorizontalAlignment="Right" VerticalAlignment="Center"/>
      </Grid>
    </Border>

    <!-- Contenu -->
    <Grid Name="Content" Grid.Row="1" Grid.Column="1" Margin="30,18,30,10">

      <!-- Bienvenue -->
      <StackPanel Name="P_bienvenue">
        <TextBlock Style="{StaticResource Big}">Bienvenue dans l'installation de NoctysAI</TextBlock>
        <TextBlock Style="{StaticResource Lead}">Cet assistant va installer NoctysAI, ton intelligence artificielle locale : elle tourne entièrement sur ton ordinateur, sans compte ni abonnement.</TextBlock>
        <TextBlock Name="WelcomeMode" Style="{StaticResource Lead}"/>
        <TextBlock Style="{StaticResource Lead}">Il est conseillé de fermer les jeux et les programmes lourds avant de continuer.</TextBlock>
        <TextBlock Style="{StaticResource Lead}">Clique sur Suivant pour continuer, ou sur Annuler pour quitter l'installation.</TextBlock>
      </StackPanel>

      <!-- Informations -->
      <DockPanel Name="P_guide" Visibility="Collapsed">
        <TextBlock DockPanel.Dock="Top" Style="{StaticResource Lead}">Lis ces informations avant de continuer.</TextBlock>
        <Border BorderBrush="{StaticResource Line}" BorderThickness="1">
          <ScrollViewer VerticalScrollBarVisibility="Auto" Padding="14,10"><StackPanel Name="GuideList"/></ScrollViewer>
        </Border>
      </DockPanel>

      <!-- Conditions -->
      <DockPanel Name="P_conditions" Visibility="Collapsed">
        <Grid DockPanel.Dock="Top" Margin="0,0,0,8">
          <TextBlock Style="{StaticResource Lead}" Margin="0,3,0,0">Lis les documents suivants :</TextBlock>
          <ComboBox Name="DocPick" Width="230" HorizontalAlignment="Right"/>
        </Grid>
        <StackPanel DockPanel.Dock="Bottom" Margin="0,8,0,0">
          <CheckBox Name="C_cgu">J'accepte les conditions d'utilisation</CheckBox>
          <CheckBox Name="C_priv">J'ai lu la politique de confidentialité</CheckBox>
          <CheckBox Name="C_adult">J'ai 18 ans ou plus (NoctysAI peut utiliser des modèles sans filtre)</CheckBox>
        </StackPanel>
        <TextBox Name="DocText" IsReadOnly="True" TextWrapping="Wrap" VerticalScrollBarVisibility="Auto" FontSize="12.5" Padding="8,6" Background="#FAFAFB"/>
      </DockPanel>

      <!-- Dossier -->
      <StackPanel Name="P_dossier" Visibility="Collapsed">
        <TextBlock Style="{StaticResource Lead}">NoctysAI sera installée dans le dossier suivant. Pour choisir un autre dossier, clique sur Parcourir.</TextBlock>
        <Grid Margin="0,6,0,10">
          <Grid.ColumnDefinitions><ColumnDefinition Width="*"/><ColumnDefinition Width="Auto"/></Grid.ColumnDefinitions>
          <TextBox Name="FolderBox" Height="24" VerticalContentAlignment="Center"/>
          <Button Name="BrowseBtn" Grid.Column="1" Margin="8,0,0,0">Parcourir…</Button>
        </Grid>
        <TextBlock Name="FolderInfo" Foreground="{StaticResource Dim}"/>
        <TextBlock Foreground="{StaticResource Dim}" Margin="0,16,0,0">Espace nécessaire : environ 1 Go pour le programme, plus la taille du modèle. Pas besoin de droits administrateur.</TextBlock>
      </StackPanel>

      <!-- Modèle -->
      <DockPanel Name="P_modele" Visibility="Collapsed">
        <TextBlock DockPanel.Dock="Top" Name="MachineText" Style="{StaticResource Lead}"/>
        <CheckBox DockPanel.Dock="Bottom" Name="C_noctys" Margin="0,8,0,0">Ajouter aussi la famille NoctysIA conseillée</CheckBox>
        <Border BorderBrush="{StaticResource Line}" BorderThickness="1">
          <ScrollViewer VerticalScrollBarVisibility="Auto" Padding="10,6"><StackPanel Name="ModelList"/></ScrollViewer>
        </Border>
      </DockPanel>

      <!-- Options -->
      <StackPanel Name="P_options" Visibility="Collapsed">
        <TextBlock Style="{StaticResource Lead}">Choisis les options, puis clique sur Suivant.</TextBlock>
        <CheckBox Name="O_desktop" IsChecked="True">Créer une icône sur le bureau</CheckBox>
        <CheckBox Name="O_auto">Lancer NoctysAI au démarrage de Windows</CheckBox>
        <CheckBox Name="O_docker" IsChecked="True">Sandbox Docker et machine virtuelle Linux (si Docker Desktop est installé)</CheckBox>
        <CheckBox Name="O_mcp" IsChecked="True">Outils MCP (connexions à d'autres programmes)</CheckBox>
        <TextBlock FontWeight="SemiBold" Margin="0,14,0,2">Quand je ferme la fenêtre :</TextBlock>
        <RadioButton Name="O_stop" GroupName="close" IsChecked="True">Arrêter l'IA (libère la carte graphique)</RadioButton>
        <RadioButton Name="O_bg" GroupName="close">Garder l'IA en arrière-plan près de l'horloge (réponses plus rapides)</RadioButton>
        <TextBlock Foreground="{StaticResource Dim}" Margin="0,14,0,0">Les fonctions en plus (voix, navigateur de l'IA, Word, vidéo…) s'ajoutent plus tard dans Réglages → Composants.</TextBlock>
      </StackPanel>

      <!-- Prêt -->
      <DockPanel Name="P_resume" Visibility="Collapsed">
        <TextBlock DockPanel.Dock="Top" Name="SummaryLead" Style="{StaticResource Lead}"/>
        <TextBox Name="SummaryBox" IsReadOnly="True" TextWrapping="Wrap" VerticalScrollBarVisibility="Auto" Padding="8,6" Background="#FAFAFB" FontSize="12.5"/>
      </DockPanel>

      <!-- Installation -->
      <DockPanel Name="P_installation" Visibility="Collapsed">
        <StackPanel DockPanel.Dock="Top">
          <TextBlock Name="CurTitle" Margin="0,0,0,6"/>
          <ProgressBar Name="InstBar" Maximum="1"/>
          <Grid Margin="0,4,0,10">
            <TextBlock Name="InstLeft" Foreground="{StaticResource Dim}" FontSize="12"/>
            <TextBlock Name="InstRight" Foreground="{StaticResource Dim}" FontSize="12" HorizontalAlignment="Right"/>
          </Grid>
          <TextBlock Name="CurDetail" Foreground="{StaticResource Dim}" FontSize="12" TextTrimming="CharacterEllipsis" TextWrapping="NoWrap"/>
          <ProgressBar Name="CurBar" Maximum="1" Height="6" Margin="0,4,0,10"/>
          <TextBlock Name="InstTitle" Visibility="Collapsed"/>
          <TextBlock Name="InstLabel" Visibility="Collapsed"/>
        </StackPanel>
        <Border BorderBrush="{StaticResource Line}" BorderThickness="1">
          <ScrollViewer Name="StepsScroll" VerticalScrollBarVisibility="Auto" Padding="10,6"><StackPanel Name="InstSteps"/></ScrollViewer>
        </Border>
      </DockPanel>

      <!-- Terminé -->
      <StackPanel Name="P_fin" Visibility="Collapsed">
        <TextBlock Name="EndTitle" Style="{StaticResource Big}">Fin de l'installation de NoctysAI</TextBlock>
        <TextBlock Name="EndText" Style="{StaticResource Lead}"/>
        <StackPanel Name="EndList" Margin="0,0,0,10"/>
        <CheckBox Name="E_launch" IsChecked="True">Lancer NoctysAI</CheckBox>
        <StackPanel Orientation="Horizontal" Margin="0,12,0,0">
          <Button Name="LogBtn" Margin="0,0,8,0">Voir le journal</Button>
          <Button Name="FolderBtn">Ouvrir le dossier</Button>
        </StackPanel>
      </StackPanel>

      <!-- Préparation (par-dessus) -->
      <Border Name="Busy" Background="#F2FFFFFF" Visibility="Collapsed">
        <StackPanel VerticalAlignment="Center" Margin="10,0">
          <TextBlock Name="BusyText" FontSize="14" Margin="0,0,0,10">Préparation…</TextBlock>
          <ProgressBar IsIndeterminate="True"/>
          <TextBlock Name="BusyDetail" Foreground="{StaticResource Dim}" FontSize="12" Margin="0,8,0,0"/>
        </StackPanel>
      </Border>
    </Grid>

    <!-- Boutons -->
    <Border Grid.Row="2" Grid.Column="0" Grid.ColumnSpan="2" Background="#F3F3F5" BorderBrush="{StaticResource Line}" BorderThickness="0,1,0,0">
      <Grid Margin="14,11">
        <TextBlock Name="Credit" Foreground="#8A8A93" FontSize="11" VerticalAlignment="Center">NoctysAI · créé avec Claude, prompté par imnoctys</TextBlock>
        <StackPanel Orientation="Horizontal" HorizontalAlignment="Right">
          <Button Name="BackBtn" Margin="0,0,6,0">&lt; Précédent</Button>
          <Button Name="NextBtn" IsDefault="True" Margin="0,0,12,0">Suivant &gt;</Button>
          <Button Name="CancelBtn">Annuler</Button>
        </StackPanel>
      </Grid>
    </Border>
  </Grid>
</Window>
'@
try { $win = [Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader $xaml)) }
catch { Log ("fenêtre impossible : " + $_.Exception.Message); exit 3 }
$ui = @{}
foreach ($n in $xaml.SelectNodes('//*[@Name]')) { $ui[$n.Name] = $win.FindName($n.Name) }
$BC = New-Object System.Windows.Media.BrushConverter
function Brush([string]$hex) { $BC.ConvertFromString($hex) }
function TB([string]$text, [string]$color = '', [double]$size = 0, [string]$weight = '') {
    $t = New-Object System.Windows.Controls.TextBlock
    $t.Text = $text; $t.TextWrapping = 'Wrap'
    if ($color) { $t.Foreground = Brush $color }
    if ($size) { $t.FontSize = $size }
    if ($weight -eq 'SemiBold') { $t.FontWeight = [System.Windows.FontWeights]::SemiBold }
    $t
}
function Card($content, [string]$border = '#DCDCE0') {
    $b = New-Object System.Windows.Controls.Border
    $b.Background = Brush '#FFFFFF'; $b.BorderBrush = Brush $border; $b.BorderThickness = 1
    $b.CornerRadius = New-Object System.Windows.CornerRadius 12
    $b.Padding = New-Object System.Windows.Thickness 18, 12, 18, 12
    $b.Margin = New-Object System.Windows.Thickness 0, 0, 0, 10
    $b.Child = $content
    $b
}

$ico = Join-Path $Source 'static\agent.ico'
$logo = Join-Path $Source 'static\icon-192.png'
try { if (Test-Path $ico) { $win.Icon = [System.Windows.Media.Imaging.BitmapFrame]::Create((New-Object Uri $ico)) } } catch {}
try { if (Test-Path $logo) { $bmp = New-Object System.Windows.Media.Imaging.BitmapImage (New-Object Uri $logo); $ui.BannerLogo.Source = $bmp; $ui.HeaderLogo.Source = $bmp } } catch {}
$ui.BannerVersion.Text = "version $Version"

# ------------------------------------------------------------------ état
$script:S = @{
    target = ''; mode = 'new'; py = ''; port = 0; token = ([guid]::NewGuid().ToString('N')); server = $null; info = $null
    model = ''; installing = $false; done = $false; ok = $false; job = $null; jobDone = $null; updLog = ''; tick = $null
}
$Pages = @('bienvenue', 'guide', 'conditions', 'dossier', 'modele', 'options', 'resume', 'installation', 'fin')
$Titles = @{ guide = @('Informations', 'Ce qu''il faut savoir sur NoctysAI avant de l''installer.');
             conditions = @('Conditions d''utilisation', 'Lis et accepte les conditions avant d''installer NoctysAI.');
             dossier = @('Dossier d''installation', 'Où NoctysAI doit-elle être installée ?');
             modele = @('Modèle d''IA', 'Choisis le « cerveau » de NoctysAI. Le modèle conseillé est en haut.');
             options = @('Options', 'Choisis comment NoctysAI s''intègre à Windows.');
             resume = @('Prêt à installer', 'L''installation peut commencer.');
             installation = @('Installation', 'Patiente pendant l''installation de NoctysAI sur ton ordinateur.') }
$script:Cur = 'bienvenue'
function Flow { if ($script:S.mode -eq 'update') { @('bienvenue', 'conditions', 'dossier', 'resume', 'installation', 'fin') } else { $Pages } }

function Draw-Steps {
    # Assistant classique : bandeau à gauche sur Bienvenue / Terminé, en-tête en haut sur les autres pages
    $edge = $script:Cur -in 'bienvenue', 'fin'
    $ui.Banner.Visibility = $(if ($edge) { 'Visible' } else { 'Collapsed' })
    $ui.Header.Visibility = $(if ($edge) { 'Collapsed' } else { 'Visible' })
    if ($edge) { [System.Windows.Controls.Grid]::SetRow($ui.Content, 0); [System.Windows.Controls.Grid]::SetRowSpan($ui.Content, 2) }
    else { [System.Windows.Controls.Grid]::SetRow($ui.Content, 1); [System.Windows.Controls.Grid]::SetRowSpan($ui.Content, 1) }
    $t = $Titles[$script:Cur]
    if ($t) {
        $ui.HeaderTitle.Text = $t[0]; $ui.HeaderSub.Text = $t[1]
        if ($script:Cur -eq 'installation' -and $script:S.mode -eq 'update') { $ui.HeaderTitle.Text = 'Mise à jour'; $ui.HeaderSub.Text = 'Patiente pendant la mise à jour de NoctysAI. Tout est gardé.' }
    }
}

function Show-Page([string]$name) {
    foreach ($p in $Pages) { $ui["P_$p"].Visibility = 'Collapsed' }
    $ui["P_$name"].Visibility = 'Visible'
    $script:Cur = $name
    $flow = @(Flow); $idx = [array]::IndexOf($flow, $name)
    $ui.BackBtn.IsEnabled = ($idx -gt 0 -and $name -notin 'installation', 'fin')
    $ui.CancelBtn.Visibility = $(if ($name -eq 'fin') { 'Hidden' } else { 'Visible' })
    $ui.NextBtn.IsEnabled = $true
    switch ($name) {
        'resume' { $ui.NextBtn.Content = $(if ($script:S.mode -eq 'update') { 'Mettre à jour' } else { 'Installer' }) }
        'installation' { $ui.NextBtn.Content = 'Suivant >'; $ui.NextBtn.IsEnabled = $false; $ui.CancelBtn.IsEnabled = $true }
        'fin' { $ui.NextBtn.Content = 'Terminer'; $ui.E_launch.Visibility = $(if ($script:S.ok) { 'Visible' } else { 'Collapsed' }) }
        default { $ui.NextBtn.Content = 'Suivant >' }
    }
    if ($name -eq 'conditions') { Check-Conditions }
    Draw-Steps
}
function Busy([string]$text, [string]$detail = '') {
    if ($text) { $ui.BusyText.Text = $text; $ui.BusyDetail.Text = $detail; $ui.Busy.Visibility = 'Visible'; $ui.NextBtn.IsEnabled = $false; $ui.BackBtn.IsEnabled = $false }
    else { $ui.Busy.Visibility = 'Collapsed'; $ui.NextBtn.IsEnabled = $true; $ui.BackBtn.IsEnabled = ($script:Cur -ne 'bienvenue') }
}
function Fail([string]$msg) {
    Log "ERREUR $msg"
    Busy ''
    [System.Windows.MessageBox]::Show($win, $msg, 'NoctysAI', 'OK', 'Error') | Out-Null
}

# ------------------------------------------------------------------ guide et conditions
$guide = @(
    @('Tout reste sur ton PC', "L'IA tourne avec Ollama sur ta carte graphique. Tes conversations, ta mémoire et tes fichiers ne quittent pas ton ordinateur, sauf si tu actives toi-même une fonction en ligne (recherche web, voix en ligne)."),
    @('Le modèle', "C'est le « cerveau » de l'IA, téléchargé une fois (de 2 à 20 Go). L'assistant te conseille celui qui tient dans ta carte graphique. Tu pourras en ajouter d'autres dans la page Modèles."),
    @('Les fonctions en plus', "Voix, navigateur de l'IA, Word, vidéo : chacune s'ajoute plus tard en un clic dans Réglages → Composants. L'installation ne met que l'essentiel."),
    @('Ta sécurité', "L'IA agit sur ton PC seulement par une liste fixe d'actions, avec un bouton d'arrêt d'urgence et un journal. Elle ne tape jamais de mots de passe et ne touche ni à ta banque ni aux paiements."),
    @('Ton téléphone', "Une fois installée, tu peux discuter avec NoctysAI depuis ton téléphone, sur ton Wi-Fi : Réglages → Téléphone, un QR code et un code à 6 chiffres."),
    @('Mises à jour et désinstallation', "Les mises à jour se font en quelques secondes et gardent tout. NoctysAI apparaît dans Paramètres → Applications : la désinstallation garde tes données par défaut."),
    @('Créé avec Claude, prompté par imnoctys', "NoctysAI a été entièrement écrit par Claude, l'IA d'Anthropic, à partir des demandes (prompts) de imnoctys (Discord : imnoctys), qui a imaginé le projet, décidé de chaque fonction et testé l'application. Projet indépendant, non affilié à Anthropic.")
)
foreach ($g in $guide) {
    [void]$ui.GuideList.Children.Add((TB $g[0] '' 13.5 'SemiBold'))
    $d = TB $g[1] '#33333A' 12.5; $d.Margin = New-Object System.Windows.Thickness 0, 2, 0, 12; $d.LineHeight = 18
    [void]$ui.GuideList.Children.Add($d)
}

$docs = [ordered]@{
    "Conditions d'utilisation" = Read-Doc 'legal\CONDITIONS_UTILISATION.md'
    'Confidentialité' = Read-Doc 'legal\CONFIDENTIALITE.md'
    'Licences tierces' = Read-Doc 'legal\LICENCES_TIERS.md'
    'Licence MIT' = Read-Doc 'LICENSE'
    'Crédits' = Read-Doc 'legal\CREDITS.md'
}
foreach ($k in $docs.Keys) { [void]$ui.DocPick.Items.Add($k) }
$ui.DocPick.Add_SelectionChanged({ $k = [string]$ui.DocPick.SelectedItem; if ($k) { $ui.DocText.Text = $docs[$k]; $ui.DocText.ScrollToHome() } })
$ui.DocPick.SelectedIndex = 0
function Check-Conditions { if ($script:Cur -eq 'conditions') { $ui.NextBtn.IsEnabled = [bool]($ui.C_adult.IsChecked -and $ui.C_cgu.IsChecked -and $ui.C_priv.IsChecked) } }
foreach ($c in 'C_adult', 'C_cgu', 'C_priv') { $ui[$c].Add_Click({ Check-Conditions }) }

# ------------------------------------------------------------------ dossier
$existing = Find-Existing
$sourceIsTemp = $Source -like "$env:TEMP*"
if ($existing -and $existing -ne $Source) { $ui.FolderBox.Text = $existing }
elseif ($sourceIsTemp) { $ui.FolderBox.Text = (Join-Path $env:LOCALAPPDATA 'Programs\NoctysAI') }
else { $ui.FolderBox.Text = $Source }
function Refresh-Folder {
    $p = $ui.FolderBox.Text.Trim()
    if ((Test-Installed $p) -and $p -ne $Source) {
        $script:S.mode = 'update'
        $v = ''; try { $v = (Get-Content (Join-Path $p 'VERSION') -Raw).Trim() } catch {}
        $ui.FolderInfo.Text = "NoctysAI $v est déjà installée ici : elle sera mise à jour en $Version. Tes conversations, ta mémoire, tes modèles et tes réglages sont gardés."
    } else {
        $script:S.mode = 'new'
        if ($p -eq $Source) { $ui.FolderInfo.Text = 'NoctysAI sera installée dans ce dossier, là où tu l''as extraite.' }
        else { $ui.FolderInfo.Text = 'Les fichiers seront copiés dans ce dossier (créé s''il n''existe pas).' }
    }
    Draw-Steps
}
$ui.FolderBox.Add_TextChanged({ Refresh-Folder })
$ui.BrowseBtn.Add_Click({
    $d = New-Object System.Windows.Forms.FolderBrowserDialog
    $d.Description = 'Dossier de NoctysAI'; $d.SelectedPath = $ui.FolderBox.Text
    if ($d.ShowDialog() -eq 'OK') {
        $p = $d.SelectedPath
        if (-not (Test-Noctys $p) -and (Split-Path -Leaf $p) -ne 'NoctysAI') { $p = Join-Path $p 'NoctysAI' }
        $ui.FolderBox.Text = $p
    }
})
Refresh-Folder
if ($script:S.mode -eq 'update') { $ui.WelcomeMode.Text = "NoctysAI est déjà installée sur ce PC ($existing) : cet assistant la mettra à jour en gardant tout." }

# ------------------------------------------------------------------ tâches en arrière-plan (la fenêtre reste fluide)
$timer = New-Object System.Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromMilliseconds(400)
$timer.Add_Tick({ try { if ($script:S.tick) { & $script:S.tick } } catch { $script:S.tick = $null; Fail ("Erreur inattendue : " + $_.Exception.Message) } })
$timer.Start()
function Start-Hidden([string]$exe, [string[]]$argv, [string]$cwd = $Source, [string]$out = '') {
    $p = @{ FilePath = $exe; ArgumentList = $argv; WorkingDirectory = $cwd; WindowStyle = 'Hidden'; PassThru = $true }
    if ($out) { $p.RedirectStandardOutput = $out; $p.RedirectStandardError = "$out.err" }
    Log ("$exe " + ($argv -join ' '))
    Start-Process @p
}
function Api([string]$path, $body = $null) {
    $u = "http://127.0.0.1:$($script:S.port)$path"
    if ($null -eq $body) { return Invoke-RestMethod -Uri $u -TimeoutSec 3 }
    $body.token = $script:S.token
    $json = $body | ConvertTo-Json -Depth 6 -Compress
    Invoke-RestMethod -Uri $u -Method Post -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($json)) -TimeoutSec 5
}

# Préparation d'une nouvelle installation : copie → Python → moteur d'installation → infos de la machine
$script:Prep = @{ phase = ''; proc = $null; t0 = 0 }
function Start-Prepare {
    $t = $ui.FolderBox.Text.Trim(); if ($t.Length -gt 3) { $t = $t.TrimEnd('\') }
    $script:S.target = $t
    try { $script:S.target = [IO.Path]::GetFullPath($script:S.target) } catch { return Fail 'Ce dossier n''est pas valide.' }
    if ($script:S.target -like "$env:TEMP*") { return Fail 'Choisis un dossier qui ne soit pas temporaire (par exemple dans Documents ou sur un autre disque).' }
    $script:Prep.phase = 'copy'
    if ($script:S.target -ne $Source) {
        try { New-Item -ItemType Directory -Force -Path $script:S.target | Out-Null } catch { return Fail "Impossible de créer $($script:S.target) : $($_.Exception.Message)" }
        Busy 'Copie des fichiers…' $script:S.target
        $script:Prep.proc = Start-Hidden 'robocopy.exe' @("`"$Source`"", "`"$($script:S.target)`"", '/E', '/XD', 'venv', '__pycache__', '_mises_a_jour', '_backups', '/NFL', '/NDL', '/NJH', '/NJS', '/NP', '/R:2', '/W:1')
    } else { $script:Prep.proc = $null; Busy 'Préparation…' }
    $script:S.tick = { Tick-Prepare }
}
function Tick-Prepare {
    $P = $script:Prep
    if ($P.proc -and -not $P.proc.HasExited) { return }
    switch ($P.phase) {
        'copy' {
            if ($P.proc -and $P.proc.ExitCode -ge 8) { $script:S.tick = $null; return Fail "La copie des fichiers a échoué (code $($P.proc.ExitCode))." }
            Busy 'Préparation…' 'Fichiers débloqués (marque « venant d''Internet » retirée)'
            Get-ChildItem -LiteralPath $script:S.target -Recurse -File -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue
            $script:S.py = Find-Python
            if ($script:S.py) { $P.phase = 'server'; $P.proc = $null; return }
            Busy 'Installation de Python…' 'Quelques secondes avec uv (outil officiel d''Astral), sinon Python 3.12 depuis winget'
            if (Get-Command winget -ErrorAction SilentlyContinue) {
                $P.proc = Start-Hidden 'winget' @('install', '-e', '--id', 'astral-sh.uv', '--accept-package-agreements', '--accept-source-agreements', '--silent')
                $P.phase = 'uv'
            } else { $script:S.tick = $null; return Fail "Python est introuvable et winget n'est pas disponible. Installe Python 3.12 depuis python.org (coche « Add python.exe to PATH »), puis relance l'installation." }
        }
        'uv' {
            Update-PathFromRegistry
            if (Get-Command uv -ErrorAction SilentlyContinue) { $P.proc = Start-Hidden 'uv' @('python', 'install', '3.12'); $P.phase = 'uvpy' }
            else { $P.proc = Start-Hidden 'winget' @('install', '-e', '--id', 'Python.Python.3.12', '--accept-package-agreements', '--accept-source-agreements', '--silent'); $P.phase = 'wingetpy' }
        }
        { $_ -in 'uvpy', 'wingetpy' } {
            Update-PathFromRegistry
            $script:S.py = Find-Python
            if (-not $script:S.py -and $P.phase -eq 'uvpy') {
                $P.proc = Start-Hidden 'winget' @('install', '-e', '--id', 'Python.Python.3.12', '--accept-package-agreements', '--accept-source-agreements', '--silent'); $P.phase = 'wingetpy'; return
            }
            if (-not $script:S.py) { $script:S.tick = $null; return Fail "Python n'a pas pu s'installer. Installe Python 3.12 depuis python.org (coche « Add python.exe to PATH »), puis relance l'installation." }
            $P.phase = 'server'
        }
        'server' {
            Busy 'Analyse de ton PC…' 'Carte graphique, mémoire, disques : pour te conseiller le bon modèle'
            $l = New-Object System.Net.Sockets.TcpListener([Net.IPAddress]::Loopback, 0); $l.Start(); $script:S.port = $l.LocalEndpoint.Port; $l.Stop()
            $env:NOCTYS_SETUP_NO_WINDOW = '1'; $env:NOCTYS_SETUP_PORT = [string]$script:S.port; $env:NOCTYS_SETUP_TOKEN = $script:S.token; $env:PYTHONUTF8 = '1'
            $script:S.server = Start-Hidden $script:S.py @("`"$(Join-Path $script:S.target 'outils\setup_gui.py')`"") $script:S.target (Join-Path $TmpDir 'moteur.log')
            $P.phase = 'info'; $P.proc = $null; $P.t0 = [DateTime]::Now
        }
        'info' {
            if ($script:S.server.HasExited) { $script:S.tick = $null; return Fail "Le moteur d'installation s'est arrêté. Journal : $(Join-Path $TmpDir 'moteur.log.err')" }
            try { $script:S.info = Api '/api/info' } catch { if (([DateTime]::Now - $P.t0).TotalSeconds -gt 90) { $script:S.tick = $null; Fail 'Le moteur d''installation ne répond pas.' }; return }
            $script:S.tick = $null
            Fill-Choices
            Busy ''
            Show-Page 'modele'
        }
    }
}

# ------------------------------------------------------------------ choix (modèle, composants)
function Fill-Choices {
    $i = $script:S.info
    $m = $i.machine
    $gpu = if ($m.gpu) { "$($m.gpu), $($m.vram) Go de mémoire graphique" } else { 'pas de carte graphique dédiée détectée' }
    $ui.MachineText.Text = "Ton PC : $gpu, $($m.ram) Go de RAM. Le modèle conseillé est rapide, sait tout faire (discussion, outils, code) et laisse de la marge à ta carte. Les plus gros sont plus intelligents mais plus lents."
    $ui.ModelList.Children.Clear()
    $first = $true
    $models = @($i.models | Sort-Object @{ Expression = { -not $_.best } })
    foreach ($x in $models) {
        $rb = New-Object System.Windows.Controls.RadioButton
        $rb.GroupName = 'model'; $rb.Tag = $x; $rb.Margin = New-Object System.Windows.Thickness 0, 4, 0, 8
        $sp = New-Object System.Windows.Controls.StackPanel
        $name = $x.title; if ($x.variant) { $name += " ($($x.variant))" }
        $head = "$name — $([math]::Round([double]$x.size, 1)) Go"
        if ($x.best) { $head += '   [conseillé]' }
        [void]$sp.Children.Add((TB $head '' 13 $(if ($x.best) { 'SemiBold' } else { '' })))
        $sub = @($x.fit_text) | Where-Object { $_ }
        if ($x.uncensored) { $sub += 'sans filtre' }
        $d = TB ($sub -join ' · ') $(if ($x.tight) { '#A86400' } else { '#5F5F6B' }) 12
        [void]$sp.Children.Add($d)
        $rb.Content = $sp
        if ($first) { $rb.IsChecked = $true; $first = $false }
        [void]$ui.ModelList.Children.Add($rb)
    }
    if ($i.noctys -and @($i.noctys).Count) {
        $ui.C_noctys.Content = "Ajouter aussi la famille NoctysIA conseillée pour ta carte (" + ((@($i.noctys) | ForEach-Object { $_.title }) -join ', ') + "), téléchargée à la fin"
    } else { $ui.C_noctys.Visibility = 'Collapsed' }

}
function Get-Model { foreach ($rb in $ui.ModelList.Children) { if ($rb.IsChecked) { return $rb.Tag } }; $null }
function Get-Components { @() }   # les fonctions en plus s'ajoutent dans l'application (Réglages → Composants)

function Fill-Summary {
    $rows = @()
    if ($script:S.mode -eq 'update') {
        $ui.SummaryLead.Text = 'NoctysAI va être mise à jour. Le serveur s''arrête quelques secondes, l''ancienne version est sauvegardée, puis la nouvelle redémarre.'
        $rows += , @('Dossier', $ui.FolderBox.Text)
        $rows += , @('Version', $Version)
        $rows += , @('Gardé', 'conversations, mémoire, modèles, réglages, fichiers, coffre')
    } else {
        $ui.SummaryLead.Text = 'Clique sur Installer pour continuer, ou sur Précédent pour revoir ou modifier tes choix.'
        $m = Get-Model
        $comps = Get-Components
        $rows += , @('Dossier', $script:S.target)
        $rows += , @('Modèle', $(if ($m) { "$($m.title) $($m.variant) · $([math]::Round([double]$m.size, 1)) Go".Replace('  ', ' ') } else { 'aucun' }))
        if ($ui.C_noctys.IsChecked -and $ui.C_noctys.Visibility -eq 'Visible') { $rows += , @('Famille NoctysIA', 'oui, à la fin') }
        $opts = @(); if ($ui.O_desktop.IsChecked) { $opts += 'icône sur le bureau' }; if ($ui.O_docker.IsChecked) { $opts += 'sandbox Docker' }; if ($ui.O_mcp.IsChecked) { $opts += 'outils MCP' }; if ($ui.O_auto.IsChecked) { $opts += 'démarrage avec Windows' }
        $rows += , @('Options', $(if ($opts.Count) { $opts -join ', ' } else { 'aucune' }))
        $rows += , @('Fermeture', $(if ($ui.O_bg.IsChecked) { 'l''IA reste en arrière-plan' } else { 'l''IA s''arrête' }))
        $rows += , @('Conditions', "acceptées (version $($script:S.info.legal_version))")
    }
    # Mémo classique « Prêt à installer »
    $ui.SummaryBox.Text = (($rows | ForEach-Object { "$($_[0]) :`r`n      $($_[1])" }) -join "`r`n`r`n")
}

# ------------------------------------------------------------------ installation
function Fmt-Time([double]$s) { if ($s -lt 0 -or [double]::IsNaN($s)) { return '' }; $s = [int]$s; if ($s -ge 3600) { '{0} h {1:00} min' -f [int][math]::Floor($s / 3600), [int](($s % 3600) / 60) } elseif ($s -ge 60) { '{0} min {1:00} s' -f [int][math]::Floor($s / 60), ($s % 60) } else { "$s s" } }
function Start-Install {
    $m = Get-Model
    $body = @{
        model = $(if ($m) { $m.name } else { '' }); model_title = $(if ($m) { $m.title } else { '' }); model_size = $(if ($m) { [double]$m.size } else { 0 })
        noctys = [bool]($ui.C_noctys.IsChecked -and $ui.C_noctys.Visibility -eq 'Visible'); data_dir = ''
        options = @{ docker = [bool]$ui.O_docker.IsChecked; mcp = [bool]$ui.O_mcp.IsChecked; autostart = [bool]$ui.O_auto.IsChecked }
        autostart = [bool]$ui.O_auto.IsChecked; components = @(Get-Components)
        fermer = $(if ($ui.O_bg.IsChecked) { 'arriere_plan' } else { 'arreter' })
        accept = @{ adult = [bool]$ui.C_adult.IsChecked; conditions = [bool]$ui.C_cgu.IsChecked; confidentialite = [bool]$ui.C_priv.IsChecked }
    }
    try { $r = Api '/api/start' $body } catch { return Fail "Impossible de démarrer l'installation : $($_.Exception.Message)" }
    if ($r.error) { return Fail $r.error }
    $script:S.installing = $true
    Show-Page 'installation'
    $script:S.tick = { Tick-Install }
}
function Step-Row($st) {
    $icon = switch ($st.status) { 'ok' { '✓' } 'run' { '›' } 'fail' { '✕' } 'warn' { '!' } 'skip' { '–' } default { '·' } }
    $col = switch ($st.status) { 'ok' { '#178A47' } 'run' { '#5B3FD9' } 'fail' { '#C42B3C' } 'warn' { '#A86400' } 'skip' { '#8A8A93' } default { '#8A8A93' } }
    $g = New-Object System.Windows.Controls.Grid; $g.Margin = '0,0,0,7'
    $c0 = New-Object System.Windows.Controls.ColumnDefinition; $c0.Width = 26
    $c2 = New-Object System.Windows.Controls.ColumnDefinition; $c2.Width = 'Auto'
    $g.ColumnDefinitions.Add($c0); $g.ColumnDefinitions.Add((New-Object System.Windows.Controls.ColumnDefinition)); $g.ColumnDefinitions.Add($c2)
    $a = TB $icon $col 14 'SemiBold'
    $sp = New-Object System.Windows.Controls.StackPanel
    [void]$sp.Children.Add((TB $st.title $(if ($st.status -in 'pending', 'skip') { '#6B6B75' } else { '#1B1B1F' }) 14 $(if ($st.status -eq 'run') { 'SemiBold' } else { '' })))
    if ($st.detail) { $d = TB $st.detail '#6B6B75' 12; [void]$sp.Children.Add($d) }
    $t = TB $(if ($st.took -gt 0 -and $st.status -ne 'run') { Fmt-Time $st.took } else { '' }) '#8A8A93' 12
    [System.Windows.Controls.Grid]::SetColumn($sp, 1); [System.Windows.Controls.Grid]::SetColumn($t, 2)
    [void]$g.Children.Add($a); [void]$g.Children.Add($sp); [void]$g.Children.Add($t)
    $g
}
function Tick-Install {
    try { $st = Api '/api/state' } catch { if ($script:S.server -and $script:S.server.HasExited) { $script:S.tick = $null; End-Install $false 'Le moteur d''installation s''est arrêté.' }; return }
    if ($st.steps) {
        $ui.InstBar.Value = [double]$st.overall
        $ui.InstLeft.Text = "{0:P0} · {1} écoulé(s)" -f [double]$st.overall, (Fmt-Time $st.elapsed)
        $eta = Fmt-Time $st.overall_eta; $ui.InstRight.Text = $(if ($eta) { "encore ≈ $eta" } else { '' })
        $cur = @($st.steps | Where-Object { $_.key -eq $st.current }) | Select-Object -First 1
        if ($cur) { $ui.CurTitle.Text = $cur.title }
        $ui.CurBar.IsIndeterminate = [bool]$st.indet
        if (-not $st.indet) { $ui.CurBar.Value = [double]$st.frac }
        $lab = [string]$st.label
        if ($st.bytes_total -gt 0) { $lab = "{0:N1} / {1:N1} Go" -f ($st.bytes_done / 1e9), ($st.bytes_total / 1e9); if ($st.speed -gt 0) { $lab += " · {0:N1} Mo/s" -f ($st.speed / 1e6) }; $e2 = Fmt-Time $st.eta; if ($e2) { $lab += " · encore $e2" } }
        $ui.CurDetail.Text = $lab
        $ui.InstLabel.Text = $(if ($st.lines) { [string](@($st.lines)[-1]) } else { '' })
        $ui.InstSteps.Children.Clear()
        foreach ($x in @($st.steps)) { [void]$ui.InstSteps.Children.Add((Step-Row $x)) }
    }
    if ($st.phase -eq 'done') { $script:S.tick = $null; End-Install ($st.result -eq 'ok') '' $st }
}
function End-Install([bool]$ok, [string]$why, $st = $null) {
    $script:S.installing = $false; $script:S.done = $true; $script:S.ok = $ok
    $ui.EndList.Children.Clear()
    if ($ok) {
        $ui.EndTitle.Text = $(if ($script:S.mode -eq 'update') { "NoctysAI est à jour ($Version)" } else { 'Fin de l''installation de NoctysAI' })
        $ui.EndText.Text = 'NoctysAI est installée sur ton ordinateur. Elle apparaît dans le menu Démarrer et dans Paramètres → Applications. Clique sur Terminer pour quitter l''assistant.'
        foreach ($tip in @('Commence par écrire « Bonjour » : l''IA se présente et te montre ce qu''elle sait faire.',
                            'Ctrl+K ouvre la recherche partout ; Ctrl+Alt+N fait apparaître NoctysAI de n''importe où.',
                            'Réglages → Composants pour ajouter une fonction plus tard ; Réglages → Téléphone pour ton mobile.')) {
            $t = TB ('•  ' + $tip) '#33333A' 12.5; $t.Margin = New-Object System.Windows.Thickness 0, 0, 0, 6; [void]$ui.EndList.Children.Add($t)
        }
        if (-not $ui.O_desktop.IsChecked -and $script:S.mode -ne 'update') {   # pas d'icône sur le bureau demandée
            foreach ($l in @((Join-Path ([Environment]::GetFolderPath('Desktop')) 'NoctysAI.lnk'), (Join-Path $env:USERPROFILE 'Desktop\NoctysAI.lnk'))) { if (Test-Path $l) { Remove-Item $l -Force -ErrorAction SilentlyContinue } }
        }
    } else {
        $ui.EndTitle.Text = 'L''installation n''a pas abouti'
        $msg = $why
        if ($st) { $f = @($st.steps | Where-Object { $_.status -eq 'fail' }) | Select-Object -First 1; if ($f) { $msg = "Étape « $($f.title) » : $($f.detail)" } }
        $ui.EndText.Text = "$msg`nTu peux relancer l'installation : ce qui est déjà fait est gardé. Le journal dit exactement ce qui s'est passé."
    }
    Show-Page 'fin'
}

# Mise à jour d'une installation existante (même moteur que la mise à jour rapide : sauvegarde, copie, relance)
function Start-Update {
    $script:S.target = $ui.FolderBox.Text.Trim()
    $script:S.installing = $true
    Show-Page 'installation'
    $ui.InstTitle.Text = 'Mise à jour en cours…'; $ui.CurTitle.Text = "NoctysAI $Version"; $ui.CurBar.IsIndeterminate = $true
    $ui.InstBar.IsIndeterminate = $true
    $script:S.updLog = Join-Path $TmpDir 'maj.log'
    $argv = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$(Join-Path $Source 'outils\maj_manuelle.ps1')`"", '-Dossier', "`"$($script:S.target)`"", '-Source', "`"$Source`"", '-SansRelance')
    $script:S.job = Start-Hidden 'powershell.exe' $argv $Source $script:S.updLog
    $script:S.tick = { Tick-Update }
}
function Tick-Update {
    $lines = @(); try { $lines = @(Get-Content -LiteralPath $script:S.updLog -Encoding UTF8 -ErrorAction Stop | Where-Object { $_.Trim() }) } catch {}
    if ($lines.Count) { $ui.CurDetail.Text = $lines[-1].Trim(); $ui.InstSteps.Children.Clear(); foreach ($l in $lines | Select-Object -Last 14) { [void]$ui.InstSteps.Children.Add((TB $l.Trim() '#5F5F6B' 13)) } }
    if (-not $script:S.job.HasExited) { return }
    $script:S.tick = $null
    $ui.InstBar.IsIndeterminate = $false; $ui.InstBar.Value = 1
    End-Install ($script:S.job.ExitCode -eq 0) "La mise à jour s'est arrêtée (code $($script:S.job.ExitCode)). Ton ancienne version est intacte."
}

# ------------------------------------------------------------------ boutons
$ui.NextBtn.Add_Click({
    try {
        switch ($script:Cur) {
            'bienvenue' { Show-Page 'guide' }
            'guide' { Show-Page 'conditions' }
            'conditions' { Show-Page 'dossier' }
            'dossier' {
                Refresh-Folder
                if ($script:S.mode -eq 'update') { Fill-Summary; Show-Page 'resume' }
                elseif ($script:S.info -and $script:S.target -eq $ui.FolderBox.Text.Trim()) { Show-Page 'modele' }
                else { Start-Prepare }
            }
            'modele' { if (-not (Get-Model)) { return Fail 'Choisis un modèle.' }; Show-Page 'options' }
            'options' { Fill-Summary; Show-Page 'resume' }
            'resume' { if ($script:S.mode -eq 'update') { Start-Update } else { Start-Install } }
            'fin' {
                $go = $script:S.ok -and [bool]$ui.E_launch.IsChecked
                if ($go -and $script:S.mode -ne 'update' -and $script:S.port) { try { Api '/api/launch' @{} | Out-Null } catch {} }
                elseif ($go) { Start-Process 'wscript.exe' -ArgumentList "`"$(Join-Path $script:S.target 'NoctysAI.vbs')`"" }
                elseif ($script:S.port) { try { Api '/api/quit' @{} | Out-Null } catch {} }
                $win.Close()
            }
        }
    } catch { Fail ("Erreur : " + $_.Exception.Message) }
})
$ui.BackBtn.Add_Click({
    $flow = @(Flow); $i = [array]::IndexOf($flow, $script:Cur)
    if ($i -gt 0) { Show-Page $flow[$i - 1] }
})
$ui.CancelBtn.Add_Click({ $win.Close() })
$ui.LogBtn.Add_Click({
    $l = Join-Path $script:S.target 'logs\installation.log'
    if ($script:S.mode -eq 'update') { $l = $script:S.updLog }
    if (Test-Path -LiteralPath $l) { Start-Process notepad.exe -ArgumentList "`"$l`"" } else { Start-Process notepad.exe -ArgumentList "`"$LogFile`"" }
})
$ui.FolderBtn.Add_Click({ if ($script:S.target) { Start-Process explorer.exe -ArgumentList "`"$($script:S.target)`"" } })
$win.Add_Closing({
    param($s, $e)
    if ($script:S.installing) {
        $r = [System.Windows.MessageBox]::Show($win, 'L''installation est en cours. La fermer l''interrompt (tu pourras la relancer). Fermer quand même ?', 'NoctysAI', 'YesNo', 'Warning')
        if ($r -ne 'Yes') { $e.Cancel = $true; return }
    }
    $timer.Stop()
    if ($script:S.server -and -not $script:S.server.HasExited) {
        if ($script:S.installing) { try { $script:S.server.Kill() } catch {} }          # interrompue à ta demande
        elseif (-not ($script:S.ok -and $script:Cur -eq 'fin')) { try { Api '/api/quit' @{} | Out-Null } catch {} }
    }
    if ($script:S.job -and -not $script:S.job.HasExited -and $script:S.installing) { try { $script:S.job.Kill() } catch {} }
})

Show-Page 'bienvenue'
try { [void]$win.ShowDialog() } catch { Log ("plantage : " + $_.Exception.ToString()); exit 3 }
if ($script:S.ok) { exit 0 } elseif ($script:S.done) { exit 1 } else { exit 2 }
