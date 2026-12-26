# Falcon

Navegador para Linux feito para ser leve: bloqueia anúncios, suspende abas paradas e adianta a próxima página. Usa o motor Chromium, por meio do Electron.

## Baixar e instalar

1. Baixe o `.AppImage` na [página de versões](https://github.com/FelipeHerrmann/falcon/releases/latest).
2. Permita a execução: botão direito no arquivo > **Propriedades** > **Permissões** > permitir executar como programa. Ou, no terminal, `chmod +x Falcon-*.AppImage`.
3. Abra com dois cliques e escolha **Instalar**. Ele vai para o menu de aplicativos, sem pedir senha.

O Falcon se instala descompactado em `~/.local/opt/navegador-leve`, porque assim abre em menos da metade do tempo do AppImage. Ocupa uns 280 MB. Quem instalou uma versão até a 1.8 passa para a pasta sozinho, na primeira abertura depois de atualizar, e os atalhos antigos continuam funcionando.

Funciona em Linux de 64 bits (x86_64). Foi testado no Linux Mint com XFCE.

## O que tem

- Bloqueador de anúncios e rastreadores, sempre ligado em todos os sites.
- Se ajusta ao computador: na primeira abertura, lê processador, memória, placa de vídeo, disco e bateria e escolhe um perfil (forte, intermediário ou modesto), que aparece em **Configurações > Velocidade**. Num computador forte, deixa até 10 páginas prontas e as abas vivas por até uma hora; num modesto, gasta só com a página na tela e o próximo clique, e guarda o cache no disco para sobrar RAM. O Vulkan, que libera o vídeo pela placa, só liga com drivers em que funciona bem.
- Abas paradas congelam e depois saem da memória. Voltam ao clicar, ou antes, ao passar o mouse.
- Páginas prontas antes do clique: os links em maior destaque, os que o mouse procura, os endereços que você está digitando e as pesquisas do Google.
- Autocompletar com o seu histórico, centenas de sites conhecidos e previsões do Google.
- Oito temas, nos modos claro e escuro, incluindo o Void, de preto puro. Também dá para trocar a fonte e o relógio e ajustar a altura da barra.
- Temas próprios: você escolhe as cores do fundo, das abas, do texto e do destaque.
- Você escolhe o que abre ao iniciar: de onde parou, uma nova guia, uma página ou um conjunto de abas.
- Favoritos, com barra, busca, edição e ordem por arraste.
- Histórico por data ou por site, com prazo para apagar, e busca na página.
- Página de downloads (`Ctrl+J`), guardada entre aberturas: progresso e velocidade, pausar, continuar, cancelar, abrir, mostrar na pasta e baixar de novo. A pasta e a pergunta de onde salvar ficam em **Configurações > Downloads**.
- Vídeo decodificado pela placa de vídeo, quando ela aceita. O YouTube abre em H.264; `NAV_VIDEO=av1` troca para AV1.

No touchpad, dois dedos para a esquerda voltam e para a direita avançam (com a rolagem natural ligada, o contrário). Dá para desligar em **Configurações**.

Atalhos: `Ctrl+T` nova aba, `Ctrl+N` nova janela, `Ctrl+Shift+T` reabre a aba fechada, `Ctrl+P` imprime, `Ctrl` com a roda do mouse muda o zoom, `Ctrl+PageUp` e `Ctrl+PageDown` trocam de aba, `Ctrl+D` guarda nos favoritos, `Ctrl+Shift+B` mostra a barra deles, `Ctrl+H` histórico, `Ctrl+J` downloads, `Ctrl+,` configurações, `Ctrl+F` busca, `F11` tela cheia. Os botões laterais do mouse voltam e avançam. O clique do meio numa aba fecha ela. Arraste uma aba para fora da faixa e ela vira uma janela própria; solte-a na faixa de outra janela para juntar as duas. Arraste a janela pela faixa das abas; nas bordas da tela ela se encaixa, e o clique duplo maximiza. Para fechar, leve o mouse ao canto superior direito.

## O que você precisa saber

- **Contador de acertos:** em **Configurações > Velocidade**, mostra quantas páginas preparadas foram abertas de verdade. Guarda só totais por dia, neste computador, sem nenhum endereço.
- **Prontidão:** ao fechar, o Falcon fica escondido na memória (uns 300 MB) para abrir de novo mais rápido. As páginas e as sessões dos sites são descartadas, como ao sair, e ele sai sozinho se faltar RAM. Dá para desligar nas configurações ou usar **Menu > Sair e liberar a memória**. Em computadores modestos, fica desligado.
- **Atualizações:** o Falcon procura versões novas neste repositório ao abrir e a cada 6 horas, e avisa na barra. Dá para baixar sozinho ou desligar nas configurações. As correções de segurança do Chromium dependem de sair uma versão nova do Falcon: para banco e contas importantes, prefira um navegador com equipe dedicada. Versões até a 1.1.0 não têm esse recurso e precisam ser trocadas à mão uma vez.
- **Não tem** extensões, senhas salvas nem sincronização. Sites com DRM, como a Netflix, não funcionam.
- **Pré-abertura:** um site pode ser acessado sem você clicar, o que gasta mais RAM e internet. Na bateria ele adianta menos. Bancos, e-mail e links que parecem comprar, sair ou apagar ficam de fora. Dá para reduzir ou desligar em **Menu > Configurações e temas**.
- **Previsões do Google:** o que você digita na barra é enviado ao Google para receber sugestões, sem os cookies da sua conta. Quando parece uma pesquisa, o Falcon também abre o resultado escondido antes do Enter; essa parte é uma pesquisa comum, com a sua conta, e pode aparecer na sua atividade do Google. Endereços completos, e-mails, números longos e textos com cara de senha não são enviados. Dá para desligar nas configurações.
- **Seus dados** ficam só no computador, em `~/.config/navegador-leve` (nome interno do projeto).

### "Este sistema bloqueia a proteção do navegador"

Algumas distribuições, como o Ubuntu 24.04 e mais novos, impedem o isolamento das páginas em programas baixados. O Falcon avisa e não abre sem você confirmar. O mais seguro é instalar, criar uma regra do AppArmor só para ele e abrir de novo pelo menu (ainda não testei esta regra num Ubuntu):

```bash
printf 'abi <abi/4.0>,\ninclude <tunables/global>\nprofile falcon @{HOME}/.local/opt/navegador-leve/app/navegador-leve flags=(unconfined) {\n  userns,\n}\n' | sudo tee /etc/apparmor.d/falcon && sudo apparmor_parser -r /etc/apparmor.d/falcon
```

### Desinstalar

```bash
rm -rf ~/.local/opt/navegador-leve ~/.local/opt/falcon ~/.local/share/applications/navegador-leve.desktop ~/.local/share/icons/hicolor/scalable/apps/falcon-navegador.svg
```

Isso mantém seus dados. Para apagá-los também, remova `~/.config/navegador-leve`.

## Desenvolver

- `npm install --ignore-scripts && npm run setup`: prepara (só na primeira vez)
- `npm start`: abre o navegador
- `npm test`, `npm run funcoes`, `npm run janelas`, `npm run paginas`, `npm run whatsapp`, `npm run youtube-uso`: testes
- `npm run comparar`: compara 10 sites com o Chrome
- `NAV_PERFIL=forte|medio|modesto`: força um perfil de computador, para comparar
- `npm run appimage`: gera o AppImage em `dist/`
- `NOVA=dist/Falcon-x.y.z-x86_64.AppImage npm run instalacao`: testa a passagem do AppImage instalado para a pasta
- `npm run instalar`: instala direto do código

Fontes embutidas: Inter, Manrope, Outfit, Space Grotesk, JetBrains Mono e Lora (SIL Open Font License, textos em `src/ui/fontes`).

Bloqueador: [Ghostery Adblocker](https://github.com/ghostery/adblocker) (MPL-2.0), com as listas EasyList, EasyPrivacy e uBlock Origin já no pacote. Motor: [Electron](https://www.electronjs.org/) (MIT) e Chromium.
