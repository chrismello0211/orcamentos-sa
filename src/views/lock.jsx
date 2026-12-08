// Senha do quadro: a tela que pede a senha e o diálogo para criar, trocar ou tirar a senha.
import { useState } from 'preact/hooks';
import { useBoard } from '../ctx.js';
import { useStore } from '../data/store.js';
import { Icon, Dialog, toast, confirmAction } from '../ui/kit.jsx';
import { dateStr } from '../lib/format.js';
import { Lock, LockOpen, Eye, EyeOff, LoaderCircle } from 'lucide';

const MIN = 4;

export function PasswordInput({ id, value, onInput, autoFocus, placeholder, autoComplete = 'current-password', label }) {
  const [show, setShow] = useState(false);
  return (
    <span class="pass">
      <input
        id={id}
        class="input pass__input"
        type={show ? 'text' : 'password'}
        value={value}
        onInput={(e) => onInput(e.currentTarget.value)}
        autoComplete={autoComplete}
        autoCapitalize="off"
        autoCorrect="off"
        spellcheck={false}
        placeholder={placeholder}
        data-autofocus={autoFocus ? '' : undefined}
        aria-label={label}
        maxLength={200}
      />
      <button type="button" class="icon-btn icon-btn--sm pass__eye" onClick={() => setShow((v) => !v)} aria-label={show ? 'Esconder a senha' : 'Mostrar a senha'} title={show ? 'Esconder' : 'Mostrar'}>
        <Icon i={show ? EyeOff : Eye} size={17} />
      </button>
    </span>
  );
}

/** Tela de quem abriu o link num aparelho que ainda não digitou a senha. */
export function LockScreen({ session }) {
  const title = useStore(session.store, (s) => s.board?.title);
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    if (!pw.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      await session.actions.enterPassword(pw);
    } catch (err) {
      setBusy(false);
      setError(err?.code === 'permission-denied' ? 'Senha incorreta. Confira e tente de novo.' : 'Sem conexão com o servidor. Confira a internet e tente de novo.');
    }
  };
  return (
    <div class="center-screen lockscreen">
      <form class="lockcard" onSubmit={submit}>
        <span class="lockcard__icon" aria-hidden="true">
          <Icon i={Lock} size={22} />
        </span>
        <h1 class="h2">{title || 'Orçamentos'}</h1>
        <p class="muted">Este quadro tem senha. Digite uma vez neste aparelho e pronto: da próxima vez ele abre direto.</p>
        <label class="field">
          <span class="field__label">Senha</span>
          <PasswordInput id="lock-pw" value={pw} onInput={(v) => (setPw(v), setError(''))} autoFocus label="Senha do quadro" />
        </label>
        {error && (
          <p class="lockcard__error" role="alert">
            {error}
          </p>
        )}
        <button class="btn btn--primary btn--lg lockcard__go" disabled={!pw.trim() || busy}>
          {busy ? <Icon i={LoaderCircle} size={18} class="spin" /> : null}
          {busy ? 'Conferindo…' : 'Entrar'}
        </button>
        <p class="lockcard__hint">Não sabe a senha? Peça para quem mandou o link.</p>
      </form>
    </div>
  );
}

/** Criar, trocar ou tirar a senha (menu ⋯ → Senha do quadro). */
export function PasswordDialog() {
  const { session, ui } = useBoard();
  const open = useStore(ui, (s) => s.password);
  const board = useStore(session.store, (s) => s.board);
  return open ? <PasswordForm key={String(board?.lockV || 0)} board={board} close={() => ui.set({ password: false })} session={session} /> : null;
}

function PasswordForm({ board, close, session }) {
  const locked = (board?.lockV || 0) > 0;
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const short = pw.trim().length > 0 && pw.trim().length < MIN;
  const mismatch = pw2.length > 0 && pw.trim().toLowerCase() !== pw2.trim().toLowerCase();
  const ready = pw.trim().length >= MIN && pw.trim().toLowerCase() === pw2.trim().toLowerCase();

  const save = async (e) => {
    e?.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    try {
      await session.actions.setPassword(pw);
      close();
      toast(locked ? 'Senha trocada. Mande a nova para quem usa o quadro.' : 'Senha criada. Mande a senha para quem usa o quadro, separada do link.', { duration: 8000 });
    } catch (err) {
      console.error(err);
      setBusy(false);
      toast('Não deu para salvar a senha. Confira a internet e tente de novo.', { tone: 'bad' });
    }
  };
  const remove = async () => {
    const ok = await confirmAction({
      title: 'Tirar a senha do quadro?',
      message: 'Qualquer pessoa com o link volta a entrar sem senha. Nenhum dado é apagado.',
      confirm: 'Tirar a senha',
      danger: true,
    });
    if (!ok) return;
    try {
      await session.actions.removePassword();
      close();
      toast('Senha removida. O link volta a abrir direto.');
    } catch {
      toast('Não deu para tirar a senha. Tente de novo.', { tone: 'bad' });
    }
  };

  return (
    <Dialog
      open
      onClose={close}
      title={locked ? 'Senha do quadro' : 'Criar senha do quadro'}
      size="sm"
      actions={
        <>
          <button class="btn" onClick={close}>
            Cancelar
          </button>
          <button class="btn btn--primary" disabled={!ready || busy} onClick={save}>
            {busy ? 'Salvando…' : locked ? 'Trocar senha' : 'Criar senha'}
          </button>
        </>
      }
    >
      <form onSubmit={save}>
        {locked ? (
          <p class="dialog__text pass-status">
            <Icon i={Lock} size={16} />
            <span>
              Este quadro tem senha
              {board?.lockBy ? `, definida por ${board.lockBy}` : ''}
              {board?.lockAt ? ` em ${dateStr(board.lockAt)}` : ''}. Para trocar, digite a nova abaixo: todo mundo vai digitar a senha nova uma vez em cada aparelho.
            </span>
          </p>
        ) : (
          <p class="dialog__text">
            Quem abrir o link vai precisar digitar a senha uma vez em cada aparelho (computador, celular). Quem já está usando também. Os dados não mudam em nada.
          </p>
        )}
        <label class="field">
          <span class="field__label">{locked ? 'Senha nova' : 'Senha'}</span>
          <PasswordInput id="pw-new" value={pw} onInput={setPw} autoFocus autoComplete="new-password" label={locked ? 'Senha nova' : 'Senha'} />
          <span class={`field__hint ${short ? 'is-bad' : ''}`}>Pelo menos {MIN} caracteres. Maiúsculas e minúsculas contam como iguais.</span>
        </label>
        <label class="field">
          <span class="field__label">Repita a senha</span>
          <PasswordInput id="pw-again" value={pw2} onInput={setPw2} autoComplete="new-password" label="Repita a senha" />
          {mismatch && <span class="field__hint is-bad">As duas senhas estão diferentes.</span>}
        </label>
        <button type="submit" hidden />
      </form>
      {locked && (
        <button class="linklike pass-remove" onClick={remove}>
          <Icon i={LockOpen} size={15} />
          Tirar a senha do quadro
        </button>
      )}
    </Dialog>
  );
}
