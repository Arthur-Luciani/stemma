# StemmaDeploy: modelo de separação (ADR 0031): onde fica, quanto falta e a etapa que o baixa.
# Carregado pelo StemmaDeploy.psm1 (dot-source, escopo do módulo). Salvo com BOM (acentos).

# --- modelo de separação (ADR 0031) ------------------------------------------------

# O .ckpt do BS-RoFormer SW (o .yaml ao lado tem 4,6 KB). O SHA256 é conferido pelo
# `app.cli fetch-model` (MODEL_FILES em backend/app/pipeline/separate.py); aqui só o tamanho,
# para a estimativa de espaço e o peso da etapa.
$script:SeparationModel = [pscustomobject]@{ File = 'BS-Roformer-SW.ckpt'; Bytes = [long]699412152 }

function Get-StemmaModelsDir {
    <# SEPARATION_MODELS_DIR do .env, ou <STORAGE_ROOT>\cache\models (o padrão do backend). #>
    param([Parameter(Mandatory)]$Context)
    $values = $Context.EnvValues
    if ($values -and $values.Contains('SEPARATION_MODELS_DIR') -and $values['SEPARATION_MODELS_DIR']) {
        return $values['SEPARATION_MODELS_DIR']
    }
    return Join-Path $Context.StorageRoot 'cache\models'
}

function Get-SeparationModelMissingBytes {
    <# Quanto do modelo falta baixar: 0 se o .ckpt já está na pasta com o tamanho certo. #>
    param([Parameter(Mandatory)][string]$ModelsDir)
    $path = Join-Path $ModelsDir $script:SeparationModel.File
    $item = Get-Item -LiteralPath $path -ErrorAction SilentlyContinue
    if ($item -and -not $item.PSIsContainer -and $item.Length -eq $script:SeparationModel.Bytes) { return [long]0 }
    return $script:SeparationModel.Bytes
}

function Get-SeparationModelStageWeight {
    <# Peso da etapa "Modelo de separação" na barra (~5 MB/s, como os componentes). #>
    param([Parameter(Mandatory)][string]$ModelsDir)
    return 1 + (Get-SeparationModelMissingBytes -ModelsDir $ModelsDir) / 50MB
}

function Install-SeparationModel {
    <#
      Etapa "Modelo de separação": `app.cli fetch-model` da release (baixa para a pasta dos
      modelos e confere o SHA256; já lá e conferido, não baixa nada). Precisa do .env no ambiente
      (STORAGE_ROOT). Uma falha não derruba a instalação: vira aviso, e a primeira separação
      tenta de novo. Devolve $true se o modelo ficou pronto.
    #>
    param([Parameter(Mandatory)][string]$ReleaseDir)
    Write-Step 'Baixando o modelo de separação (~700 MB, só na primeira vez)'
    try {
        Invoke-StemmaCli -ReleaseDir $ReleaseDir -Arguments @('fetch-model')
        Write-Step 'Modelo de separação pronto'
        return $true
    }
    catch {
        Write-Warning "O modelo de separação não foi baixado agora ($($_.Exception.Message.TrimEnd('.'))). A primeira separação tenta de novo."
        return $false
    }
}
