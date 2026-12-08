# Pester 5: Invoke-Pester deploy/tests (no CI roda no Windows PowerShell 5.1, job `installer`).
# Testes do StemmaDeploy.Model.ps1 (modelo de separação, ADR 0031).

BeforeAll {
    Import-Module (Join-Path $PSScriptRoot '..\StemmaDeploy.psm1') -Force
}

Describe 'Get-StemmaModelsDir' {
    It 'padrão do backend: <STORAGE_ROOT>\cache\models' {
        $context = [pscustomobject]@{ EnvValues = [ordered]@{ STORAGE_ROOT = 'D:\dados' }; StorageRoot = 'D:\dados' }
        Get-StemmaModelsDir $context | Should -Be (Join-Path 'D:\dados' 'cache\models')
    }

    It 'SEPARATION_MODELS_DIR do .env vale mais' {
        $context = [pscustomobject]@{ EnvValues = [ordered]@{ SEPARATION_MODELS_DIR = 'E:\modelos' }; StorageRoot = 'D:\dados' }
        Get-StemmaModelsDir $context | Should -Be 'E:\modelos'
    }
}

Describe 'Modelo na pasta de dados' {
    BeforeAll {
        # Tamanho de verdade: 699 412 152 bytes (~667 MiB, a conta de "~700 MB" do instalador).
        InModuleScope StemmaDeploy { $script:SeparationModel.Bytes } | Should -Be 699412152
        $script:realBytes = InModuleScope StemmaDeploy { $script:SeparationModel.Bytes }
        # Nos testes, um "modelo" de 16 bytes.
        InModuleScope StemmaDeploy { $script:SeparationModel.Bytes = [long]16 }
    }
    AfterAll {
        InModuleScope StemmaDeploy -Parameters @{ Bytes = $script:realBytes } { param($Bytes) $script:SeparationModel.Bytes = $Bytes }
    }

    It 'falta inteiro sem o arquivo (ou com outro tamanho) e nada quando já está lá' {
        $dir = Join-Path $TestDrive 'models'
        Get-SeparationModelMissingBytes -ModelsDir $dir | Should -Be 16
        New-Item -ItemType Directory -Force -Path $dir | Out-Null
        [IO.File]::WriteAllBytes((Join-Path $dir 'BS-Roformer-SW.ckpt'), [byte[]]::new(10))
        Get-SeparationModelMissingBytes -ModelsDir $dir | Should -Be 16
        [IO.File]::WriteAllBytes((Join-Path $dir 'BS-Roformer-SW.ckpt'), [byte[]]::new(16))
        Get-SeparationModelMissingBytes -ModelsDir $dir | Should -Be 0
        Get-SeparationModelStageWeight -ModelsDir $dir | Should -Be 1
    }
}

Describe 'Get-SeparationModelStageWeight' {
    It 'baixar o modelo pesa como ~700 MB de componentes' {
        Get-SeparationModelStageWeight -ModelsDir (Join-Path $TestDrive 'vazio') | Should -BeGreaterThan 10
    }
}

Describe 'Install-SeparationModel' {
    BeforeEach { Mock -ModuleName StemmaDeploy Write-Step {} }

    It 'roda o fetch-model com o CLI da release' {
        Mock -ModuleName StemmaDeploy Invoke-StemmaCli {}
        Install-SeparationModel -ReleaseDir 'C:\stemma\releases\v2.0.0' | Should -BeTrue
        Should -Invoke -ModuleName StemmaDeploy Invoke-StemmaCli -Times 1 -Exactly -ParameterFilter {
            $ReleaseDir -eq 'C:\stemma\releases\v2.0.0' -and ($Arguments -join ' ') -eq 'fetch-model'
        }
    }

    It 'uma falha vira aviso, sem derrubar a instalação' {
        Mock -ModuleName StemmaDeploy Invoke-StemmaCli { throw "'python.exe -m app.cli fetch-model' falhou (código 1)." }
        $saida = @(Install-SeparationModel -ReleaseDir 'C:\r' 3>&1)
        $saida | Where-Object { $_ -is [bool] } | Should -BeFalse
        $aviso = @($saida | Where-Object { $_ -is [Management.Automation.WarningRecord] })
        $aviso.Count | Should -Be 1
        $aviso[0].Message | Should -BeLike '*não foi baixado agora*primeira separação tenta de novo*'
    }
}
