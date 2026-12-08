// "Instalar o app": usa o pedido do navegador quando existe; senão, mostra o passo a passo do aparelho.
import { useBoard } from '../ctx.js';
import { useStore } from '../data/store.js';
import { Icon, Dialog, toast } from '../ui/kit.jsx';
import { platform, canPromptInstall, promptInstall } from '../lib/pwa.js';
import { Share, SquarePlus, EllipsisVertical, MonitorDown, Smartphone } from 'lucide';

/** Ação do menu: pede ao navegador ou abre as instruções. */
export async function startInstall(ui) {
  if (canPromptInstall()) {
    const outcome = await promptInstall();
    if (outcome === 'accepted') toast('Pronto: o app está na tela inicial. Ele abre direto neste quadro.', { duration: 8000 });
    if (outcome) return;
  }
  ui.set({ install: true });
}

function Steps({ items }) {
  return (
    <ol class="install__steps">
      {items.map((s, i) => (
        <li key={i}>{s}</li>
      ))}
    </ol>
  );
}

export function InstallDialog() {
  const { ui } = useBoard();
  const open = useStore(ui, (s) => s.install);
  if (!open) return null;
  const p = platform();
  const close = () => ui.set({ install: false });
  let body;
  if (p.os === 'ios' && p.browser === 'safari') {
    body = (
      <>
        <Steps
          items={[
            <>
              Toque em <strong>Compartilhar</strong> <Icon i={Share} size={16} class="install__glyph" /> {p.device === 'ipad' ? '(no alto da tela, ao lado do endereço)' : '(na barra de baixo ou no menu ⋯ ao lado do endereço)'}.
            </>,
            <>
              Role e escolha <strong>Adicionar à Tela de Início</strong> <Icon i={SquarePlus} size={16} class="install__glyph" />.
            </>,
            <>
              Deixe ligada a opção <strong>Abrir como app</strong>, se aparecer, e toque em <strong>Adicionar</strong>.
            </>,
          ]}
        />
        <p class="install__note">O ícone abre direto neste quadro. No iPhone e no iPad o app instalado guarda os dados à parte: na primeira vez ele pede o seu nome (e a senha do quadro, se houver).</p>
      </>
    );
  } else if (p.os === 'ios') {
    body = (
      <>
        <Steps
          items={[
            <>
              Toque em <strong>Compartilhar</strong> <Icon i={Share} size={16} class="install__glyph" /> no menu do navegador.
            </>,
            <>
              Escolha <strong>Adicionar à Tela de Início</strong>.
            </>,
          ]}
        />
        <p class="install__note">Se essa opção não aparecer, abra este mesmo link no Safari e faça por lá.</p>
      </>
    );
  } else if (p.os === 'android') {
    body = (
      <>
        <Steps
          items={[
            <>
              Toque no menu <Icon i={EllipsisVertical} size={16} class="install__glyph" /> do navegador (no canto de cima).
            </>,
            <>
              Escolha <strong>Instalar app</strong> ou <strong>Adicionar à tela inicial</strong>.
            </>,
            <>Confirme. O ícone aparece junto com os outros apps e abre direto neste quadro.</>,
          ]}
        />
        {p.browser === 'firefox' && <p class="install__note">No Firefox a opção se chama “Adicionar à tela inicial”. No Chrome a instalação fica mais completa.</p>}
      </>
    );
  } else if (p.browser === 'safari') {
    body = (
      <Steps
        items={[
          <>
            No menu <strong>Arquivo</strong> do Safari, escolha <strong>Adicionar ao Dock</strong>.
          </>,
          <>Confirme o nome. O app abre numa janela própria, direto neste quadro.</>,
        ]}
      />
    );
  } else if (p.browser === 'firefox') {
    body = <p class="dialog__text">O Firefox no computador não instala apps de sites. Abra este mesmo link no Chrome ou no Edge e use “Instalar o app” por lá; o link continua funcionando no Firefox normalmente.</p>;
  } else {
    body = (
      <>
        <Steps
          items={[
            <>
              Na barra de endereço, clique no ícone de instalar <Icon i={MonitorDown} size={16} class="install__glyph" /> (à direita), ou abra o menu ⋮ do navegador.
            </>,
            <>
              Escolha <strong>Instalar Orçamentos</strong> (no Edge: Apps → Instalar este site como app).
            </>,
            <>O app abre numa janela própria, direto neste quadro, e fica no menu Iniciar ou na barra de tarefas.</>,
          ]}
        />
        <p class="install__note">Se não aparecer a opção, o app talvez já esteja instalado neste computador.</p>
      </>
    );
  }
  return (
    <Dialog
      open
      onClose={close}
      title="Instalar o app"
      size="sm"
      actions={
        <button class="btn btn--primary" onClick={close}>
          Entendi
        </button>
      }
    >
      <div class="install">
        <span class="install__icon" aria-hidden="true">
          <Icon i={Smartphone} size={20} />
        </span>
        <p class="dialog__text">Com o app instalado, o quadro abre com um toque, em tela cheia, e continua mostrando os dados mesmo sem internet.</p>
      </div>
      {body}
    </Dialog>
  );
}
