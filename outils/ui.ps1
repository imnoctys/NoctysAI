# Affichage commun des scripts de NoctysAI (installation, lancement, arrêt) : bannière, étapes,
# barres de progression, attente animée, cadres. Compatible Windows PowerShell 5.1.
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}

$script:UI_Full = [string][char]0x2588
$script:UI_Light = [string][char]0x2591
$script:UI_Spin = @([char]0x280B, [char]0x2819, [char]0x2839, [char]0x2838, [char]0x283C, [char]0x2834, [char]0x2826, [char]0x2827, [char]0x2807, [char]0x280F)
$script:UI_H = [string][char]0x2500
$script:UI_V = [string][char]0x2502

function Get-AgentWidth { try { return [Math]::Max(60, [Math]::Min(110, [Console]::WindowWidth - 2)) } catch { return 90 } }

function Show-AgentBanner([string]$title, [string]$subtitle) {
    try { Clear-Host } catch {}
    try { $Host.UI.RawUI.WindowTitle = "NoctysAI - $title" } catch {}
    # Logo en lettres de blocs, une couleur par lettre (degrade cyan -> magenta)
    $logo = @(
        '▄▀▀▀▄ ▄▀▀▀▀ █▀▀▀▀ █▄  █ ▀▀█▀▀    ▀█▀ ▄▀▀▀▄',
        '█▀▀▀█ █  ▀█ █▀▀▀  █ ▀▄█   █       █  █▀▀▀█',
        '▀   ▀  ▀▀▀  ▀▀▀▀▀ ▀   ▀   ▀      ▀▀▀ ▀   ▀'
    )
    $cuts = @(0, 6, 12, 18, 24, 33, 37, 42)
    $colors = @('Cyan', 'Cyan', 'Blue', 'Blue', 'Magenta', 'Magenta', 'Magenta')
    $side = @("   $title", "   $subtitle", '')
    $sideColors = @('White', 'DarkGray', 'DarkGray')
    Write-Host ''
    for ($r = 0; $r -lt 3; $r++) {
        Write-Host '  ' -NoNewline
        for ($i = 0; $i -lt 7; $i++) {
            $len = [Math]::Min($cuts[$i + 1], $logo[$r].Length) - $cuts[$i]
            if ($len -gt 0) { Write-Host $logo[$r].Substring($cuts[$i], $len) -ForegroundColor $colors[$i] -NoNewline }
        }
        Write-Host $side[$r] -ForegroundColor $sideColors[$r]
    }
    Write-Host ('  ' + ($script:UI_H * ((Get-AgentWidth) - 4))) -ForegroundColor DarkGray
}

function Get-AgentBar([double]$frac, [int]$width = 30) {
    if ($frac -lt 0) { $frac = 0 }
    if ($frac -gt 1) { $frac = 1 }
    $n = [int][Math]::Round($frac * $width)
    return ($script:UI_Full * $n) + ($script:UI_Light * ($width - $n))
}

function Write-AgentProgress([int]$index, [int]$total, [string]$name) {
    $pct = [int](100 * ($index - 1) / [Math]::Max(1, $total))
    try { $Host.UI.RawUI.WindowTitle = "NoctysAI - $pct % - $name" } catch {}
    Write-Host ''
    Write-Host ('  ' + (Get-AgentBar ($pct / 100) 26)) -ForegroundColor Magenta -NoNewline
    Write-Host (' {0,3} %  ' -f $pct) -ForegroundColor DarkGray -NoNewline
    Write-Host ('{0}/{1}  ' -f $index, $total) -ForegroundColor DarkCyan -NoNewline
    Write-Host $name -ForegroundColor White
}

function Write-AgentLine([string]$status, [string]$text) {
    switch ($status) {
        'ok'   { $mark = [char]0x2714; $c = 'Green' }
        'warn' { $mark = '!'; $c = 'Yellow' }
        'fail' { $mark = [char]0x2718; $c = 'Red' }
        'info' { $mark = [char]0x2022; $c = 'Gray' }
        default { $mark = [char]0x2013; $c = 'DarkGray' }
    }
    Write-Host ('     {0} ' -f $mark) -ForegroundColor $c -NoNewline
    Write-Host $text -ForegroundColor $(if ($status -eq 'info') { 'Gray' } else { $c })
}

function Write-AgentLive([string]$text) {
    $w = Get-AgentWidth
    if ($text.Length -gt $w) { $text = $text.Substring(0, $w - 1) + [char]0x2026 }
    [Console]::Write("`r" + $text.PadRight($w))
}

function Clear-AgentLive { [Console]::Write("`r" + (' ' * (Get-AgentWidth)) + "`r") }

# Attente animée : spinner + barre de temps + message, jusqu'à ce que $Test renvoie vrai.
function Wait-Agent([scriptblock]$Test, [int]$Timeout = 60, [string]$Label = 'Patiente') {
    $start = Get-Date
    $i = 0
    while ($true) {
        if (& $Test) { Clear-AgentLive; return $true }
        $elapsed = ((Get-Date) - $start).TotalSeconds
        if ($elapsed -ge $Timeout) { Clear-AgentLive; return $false }
        $spin = $script:UI_Spin[$i % $script:UI_Spin.Count]
        Write-AgentLive ('     {0} {1}  {2} {3,3} s' -f $spin, $Label, (Get-AgentBar ($elapsed / $Timeout) 18), [int]$elapsed)
        Start-Sleep -Milliseconds 250
        $i++
    }
}

function Write-AgentPanel([string]$title, [string[]]$rows, [string]$color = 'Magenta') {
    $w = (Get-AgentWidth) - 6
    Write-Host ''
    Write-Host ('  ' + [char]0x256D + $script:UI_H + ' ' + $title + ' ' + ($script:UI_H * [Math]::Max(1, $w - $title.Length - 3)) + [char]0x256E) -ForegroundColor $color
    foreach ($r in $rows) {
        $t = $r
        if ($t.Length -gt $w - 2) { $t = $t.Substring(0, $w - 3) + [char]0x2026 }
        Write-Host ('  ' + $script:UI_V + ' ') -ForegroundColor $color -NoNewline
        Write-Host $t.PadRight($w - 1) -ForegroundColor White -NoNewline
        Write-Host $script:UI_V -ForegroundColor $color
    }
    Write-Host ('  ' + [char]0x2570 + ($script:UI_H * $w) + [char]0x256F) -ForegroundColor $color
}

function Test-AgentUrl([string]$url, [int]$timeoutMs = 1500) {
    try {
        $r = [System.Net.WebRequest]::Create($url)
        $r.Timeout = $timeoutMs
        $resp = $r.GetResponse()
        $resp.Close()
        return $true
    } catch [System.Net.WebException] {
        if ($_.Exception.Response) { return $true }  # le serveur répond (même par une erreur)
        return $false
    } catch { return $false }
}

function Show-AgentError([string]$message, [string]$logFile) {
    try {
        Add-Type -AssemblyName PresentationFramework
        [void][System.Windows.MessageBox]::Show($message, 'NoctysAI', 'OK', 'Error')
    } catch {}
    if ($logFile -and (Test-Path $logFile)) { Start-Process notepad.exe -ArgumentList ('"' + $logFile + '"') }
}

# ---------------------------------------------------------------------------------------------
# Écran d'accueil animé (Setup-NoctysAI) : ciel étoilé, logo NOCTYS qui apparaît en vague de couleurs,
# le chat qui cligne des yeux. Utilise seulement la position du curseur et les 16 couleurs de la
# console : marche dans toutes les fenêtres (conhost, Windows Terminal), même sans séquences VT.
# ---------------------------------------------------------------------------------------------
$script:NX_Logo = @(
    '#...#..###...####.#####.#...#..####',
    '##..#.#...#.#.......#....#.#..#....',
    '#.#.#.#...#.#.......#.....#....###.',
    '#..##.#...#.#.......#.....#.......#',
    '#...#..###...####...#.....#...####.'
)
$script:NX_Pal = @('Cyan', 'DarkCyan', 'Blue', 'DarkBlue', 'Magenta', 'DarkMagenta', 'Magenta', 'Blue')
$script:NX_Cat = @{
    open  = @(' /\_/\ ', '( o.o )', ' > ^ < ')
    shut  = @(' /\_/\ ', '( -.- )', ' > ^ < ')
    happy = @(' /\_/\ ', '( ^.^ )', ' > ^ < ')
}

function Test-AgentAnimated {
    try { return (-not [Console]::IsOutputRedirected) -and [Console]::WindowWidth -ge 60 -and [Console]::WindowHeight -ge 20 } catch { return $false }
}

function Write-AgentAt([int]$x, [int]$y, [string]$text, [string]$color = 'Gray') {
    try {
        if ($y -lt 0 -or $y -ge [Console]::WindowHeight -or $x -lt 0) { return }
        $max = [Console]::WindowWidth - $x - 1
        if ($max -le 0) { return }
        if ($text.Length -gt $max) { $text = $text.Substring(0, $max) }
        [Console]::SetCursorPosition($x, $y)
        [Console]::ForegroundColor = $color
        [Console]::Write($text)
    } catch {}
}

function Show-AgentSplash([string]$subtitle = 'Installation de ton IA locale') {
    if (-not (Test-AgentAnimated)) { Show-AgentBanner 'Installation' $subtitle; return }
    try {
        [Console]::CursorVisible = $false
        Clear-Host
        $W = [Console]::WindowWidth; $H = [Console]::WindowHeight
        $lw = $script:NX_Logo[0].Length * 2
        $x0 = [Math]::Max(10, [int](($W - $lw) / 2))
        $y0 = [Math]::Max(2, [int]($H / 2) - 6)
        $rnd = New-Object System.Random 7
        $stars = @(); for ($i = 0; $i -lt 70; $i++) { $stars += , @($rnd.Next(0, $W - 1), $rnd.Next(0, $H - 1), $rnd.Next(0, 4)) }
        $frames = 34
        for ($f = 0; $f -le $frames; $f++) {
            # étoiles qui scintillent
            foreach ($s in $stars) {
                if ($s[1] -ge $y0 - 1 -and $s[1] -le $y0 + 9 -and $s[0] -ge $x0 - 12 -and $s[0] -le $x0 + $lw) { continue }
                $tw = ($f + $s[2] * 3) % 8
                $ch = @('.', '.', '+', '*', '+', '.', ' ', ' ')[$tw]
                $col = @('DarkGray', 'DarkGray', 'Gray', 'White', 'Gray', 'DarkGray', 'DarkGray', 'DarkGray')[$tw]
                Write-AgentAt $s[0] $s[1] $ch $col
            }
            # logo : chaque colonne apparaît puis prend la couleur de la vague
            $reveal = [int]($f / $frames * ($script:NX_Logo[0].Length + 8))
            for ($r = 0; $r -lt 5; $r++) {
                $row = $script:NX_Logo[$r]
                for ($c = 0; $c -lt $row.Length; $c++) {
                    if ($c -gt $reveal) { break }
                    if ($row[$c] -ne '#') { continue }
                    $edge = $reveal - $c
                    if ($edge -lt 2) { $col = 'White' } else { $col = $script:NX_Pal[[int](($c / 5) + $f / 3) % $script:NX_Pal.Count] }
                    Write-AgentAt ($x0 + $c * 2) ($y0 + $r) ([string][char]0x2588 * 2) $col
                }
            }
            # le chat
            $mood = if ($f -eq $frames) { 'happy' } elseif (($f % 14) -eq 9) { 'shut' } else { 'open' }
            for ($r = 0; $r -lt 3; $r++) { Write-AgentAt ($x0 - 11) ($y0 + 1 + $r) $script:NX_Cat[$mood][$r] 'Magenta' }
            Write-AgentAt ($x0 - 4) ($y0 + 2) (@('  ~', ' ~ ', '~  ', ' ~ ')[$f % 4]) 'DarkMagenta'
            # sous-titre tapé lettre par lettre
            $n = [Math]::Min($subtitle.Length, [int]($f * $subtitle.Length / ($frames - 6)))
            $sx = [Math]::Max(0, [int](($W - $subtitle.Length) / 2))
            Write-AgentAt $sx ($y0 + 7) ($subtitle.Substring(0, $n)) 'Gray'
            # barre de chargement fine qui se remplit en dégradé
            $bw = 44; $bx = [Math]::Max(0, [int](($W - $bw) / 2)); $fill = [int]($bw * $f / $frames)
            for ($k = 0; $k -lt $bw; $k++) {
                if ($k -lt $fill) { Write-AgentAt ($bx + $k) ($y0 + 9) ([string][char]0x2501) $script:NX_Pal[[int]($k / 6) % $script:NX_Pal.Count] }
                else { Write-AgentAt ($bx + $k) ($y0 + 9) ([string][char]0x2500) 'DarkGray' }
            }
            Start-Sleep -Milliseconds 40
        }
        $script:NX_SpinY = $y0 + 11
        $script:NX_SpinX = $sx
    } catch {
        Show-AgentBanner 'Installation' $subtitle
    } finally {
        try { [Console]::ResetColor() } catch {}
    }
}

# Fait tourner une animation (étoiles + spinner + message) pendant qu'un programme travaille.
# Renvoie le code de sortie du programme.
function Invoke-AgentAnimated([string]$file, [string[]]$arguments, [string]$label) {
    $p = Start-Process -FilePath $file -ArgumentList $arguments -PassThru -WindowStyle Hidden
    $i = 0
    $start = Get-Date
    while (-not $p.HasExited) {
        Write-AgentSpin $label $i ((Get-Date) - $start)
        Start-Sleep -Milliseconds 90
        $i++
    }
    Write-AgentSpin '' -1 ([TimeSpan]::Zero)
    try { return $p.ExitCode } catch { return 1 }
}

function Write-AgentSpin([string]$label, [int]$i, [TimeSpan]$el) {
    if (-not (Test-AgentAnimated) -or -not $script:NX_SpinY) {
        if ($i -eq 0) { Write-AgentLine 'run' $label }
        return
    }
    $W = [Console]::WindowWidth
    if ($i -lt 0) { Write-AgentAt 0 $script:NX_SpinY (' ' * ($W - 1)) 'Gray'; return }
    $spin = [string]$script:UI_Spin[$i % $script:UI_Spin.Count]
    $dots = '.' * (1 + ($i / 4) % 3)
    $t = '{0:mm\:ss}' -f $el
    $text = "$spin  $label$dots".PadRight([Math]::Min(70, $W - 12)) + $t
    $x = [Math]::Max(0, [int](($W - $text.Length) / 2))
    Write-AgentAt 0 $script:NX_SpinY (' ' * ($W - 1)) 'Gray'
    Write-AgentAt $x $script:NX_SpinY $text $script:NX_Pal[[int]($i / 3) % $script:NX_Pal.Count]
    try { [Console]::ResetColor() } catch {}
}
