import React, { useState, useEffect, useRef } from 'react';
import { ref, set, get, update, onValue, runTransaction } from 'firebase/database';
import { db, conectarJogador } from './firebase';
import { Trophy, Clock, Sparkles, Users, RotateCcw, LogOut, Volume2, VolumeX, Zap } from 'lucide-react';

const AVATARES = [
  '🦁', '🐼', '🦊', '🐸', '🦄', '🦖', '🐙', '🚀',
  '🐶', '🐱', '🐭', '🐹', '🐰', '🐻', '🐨', '🐯',
  '🐷', '🐮', '🐵', '🐔', '🐧', '🐦', '🦉', '🐺',
  '🐗', '🐴', '🐝', '🐛', '🦋', '🐢', '🐬', '🦈'
];
const TEMAS = ['Matemática', 'Animais', 'Desenhos e Filmes', 'Ciências', 'Geografia', 'Conhecimentos Gerais'];
const NIVEIS = ['Fácil', 'Médio', 'Difícil'];
const QUANTIDADES = [5, 10, 15];
const TEMPOS = [8, 10, 15, 20, 30];

function tocarSom(tipo, somAtivo) {
  if (!somAtivo) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    const agora = ctx.currentTime;
    if (tipo === 'acerto') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(523.25, agora);
      osc.frequency.setValueAtTime(659.25, agora + 0.1);
      osc.frequency.setValueAtTime(783.99, agora + 0.2);
      gain.gain.setValueAtTime(0.25, agora);
      gain.gain.exponentialRampToValueAtTime(0.01, agora + 0.45);
      osc.start(agora);
      osc.stop(agora + 0.45);
    } else if (tipo === 'atrasado') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(440, agora);
      osc.frequency.setValueAtTime(350, agora + 0.12);
      gain.gain.setValueAtTime(0.2, agora);
      gain.gain.exponentialRampToValueAtTime(0.01, agora + 0.28);
      osc.start(agora);
      osc.stop(agora + 0.28);
    } else if (tipo === 'erro') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(200, agora);
      osc.frequency.linearRampToValueAtTime(120, agora + 0.35);
      gain.gain.setValueAtTime(0.25, agora);
      gain.gain.exponentialRampToValueAtTime(0.01, agora + 0.35);
      osc.start(agora);
      osc.stop(agora + 0.35);
    }
  } catch (e) {}
}

export default function App() {
  const [meuId, setMeuId] = useState(null);
  const [nome, setNome] = useState(() => localStorage.getItem('quiz_nome') || '');
  const [avatar, setAvatar] = useState(() => localStorage.getItem('quiz_avatar') || '🦁');
  const [codigoInput, setCodigoInput] = useState('');
  const [codigoSala, setCodigoSala] = useState('');
  const [sala, setSala] = useState(null);
  const [temaCustom, setTemaCustom] = useState('');
  const [carregandoIA, setCarregandoIA] = useState(false);
  const [erroMsg, setErroMsg] = useState('');
  const [tempoRestante, setTempoRestante] = useState(15);
  const [somAtivo, setSomAtivo] = useState(true);
  const [enviandoClique, setEnviandoClique] = useState(false);
  // Guarda localmente o clique de quem bateu frações de segundo depois do vencedor
  const [cliqueAtrasado, setCliqueAtrasado] = useState(null);

  const ultimoFeedbackSom = useRef('');
  const jaErreiSom = useRef('');

  useEffect(() => {
    const unsub = conectarJogador((uid) => setMeuId(uid));
    return () => unsub && unsub();
  }, []);

  useEffect(() => {
    let wakeLock = null;
    const ativarWakeLock = async () => {
      if ('wakeLock' in navigator) {
        try { wakeLock = await navigator.wakeLock.request('screen'); } catch (e) {}
      }
    };
    ativarWakeLock();
    return () => { if (wakeLock) wakeLock.release(); };
  }, []);

  useEffect(() => {
    if (!codigoSala) return;
    const salaRef = ref(db, `rooms/${codigoSala}`);
    const unsub = onValue(salaRef, (snapshot) => {
      const dados = snapshot.val();
      if (!dados) {
        setSala(null);
        setCodigoSala('');
        return;
      }
      setSala(dados);
      setEnviandoClique(false);
    });
    return () => unsub();
  }, [codigoSala]);

  // Limpa o registro de clique atrasado sempre que muda de pergunta ou volta ao lobby
  useEffect(() => {
    setCliqueAtrasado(null);
  }, [sala?.currentQuestion, sala?.status]);

  // Sons e vibração
  useEffect(() => {
    if (!sala || sala.status !== 'PLAYING') return;

    const minhaTentativaErrada = sala.wrongAttempts?.[meuId];
    const chaveMeuErro = `${sala.currentQuestion}-${minhaTentativaErrada}`;
    if (minhaTentativaErrada !== undefined && jaErreiSom.current !== chaveMeuErro) {
      jaErreiSom.current = chaveMeuErro;
      tocarSom('erro', somAtivo);
      if (navigator.vibrate) navigator.vibrate([100, 50, 100]);
    }

    if (sala.roundState === 'FEEDBACK' && sala.lastResult) {
      const chaveFeedback = `${sala.currentQuestion}-FEEDBACK-${sala.lastResult.reason}`;
      if (ultimoFeedbackSom.current !== chaveFeedback) {
        ultimoFeedbackSom.current = chaveFeedback;
        if (sala.lastResult.reason === 'CORRECT') {
          if (sala.lastResult.winnerId === meuId) {
            tocarSom('acerto', somAtivo);
            if (navigator.vibrate) navigator.vibrate([80, 40, 140]);
          } else {
            tocarSom('atrasado', somAtivo);
          }
        } else {
          tocarSom('erro', somAtivo);
        }
      }
    }
  }, [sala, meuId, somAtivo]);

  // Cronômetro geral da pergunta
  useEffect(() => {
    if (!sala || sala.status !== 'PLAYING' || sala.roundState !== 'OPEN' || !sala.questionStartedAt) return;
    const limite = sala.settings?.answerTime || 15;

    const timer = setInterval(() => {
      const passados = (Date.now() - sala.questionStartedAt) / 1000;
      const restante = Math.max(0, Math.ceil(limite - passados));
      setTempoRestante(restante);

      if (passados >= limite && sala.hostId === meuId) {
        clearInterval(timer);
        encerrarPorTempoEsgotado();
      }
    }, 200);

    return () => clearInterval(timer);
  }, [sala?.roundState, sala?.questionStartedAt, sala?.currentQuestion, codigoSala, meuId]);

  // Avança automaticamente para a próxima pergunta após 3.2 segundos
  useEffect(() => {
    if (!sala || sala.status !== 'PLAYING' || sala.roundState !== 'FEEDBACK') return;
    if (sala.hostId !== meuId) return;

    const perguntaAtualIdx = sala.currentQuestion;
    const timeout = setTimeout(async () => {
      const snap = await get(ref(db, `rooms/${codigoSala}`));
      if (!snap.exists()) return;
      const atual = snap.val();
      if (atual.status !== 'PLAYING' || atual.roundState !== 'FEEDBACK' || atual.currentQuestion !== perguntaAtualIdx) {
        return;
      }

      const proxima = atual.currentQuestion + 1;
      if (proxima >= (atual.questions?.length || 0)) {
        await update(ref(db, `rooms/${codigoSala}`), { status: 'FINISHED' });
      } else {
        await update(ref(db, `rooms/${codigoSala}`), {
          currentQuestion: proxima,
          roundState: 'OPEN',
          questionStartedAt: Date.now(),
          wrongAttempts: null,
          lastResult: null
        });
      }
    }, 3200);

    return () => clearTimeout(timeout);
  }, [sala?.roundState, sala?.currentQuestion, sala?.status, codigoSala, meuId]);

  const salvarPerfil = () => {
    localStorage.setItem('quiz_nome', nome.trim());
    localStorage.setItem('quiz_avatar', avatar);
  };

  const criarSala = async () => {
    if (!nome.trim()) return setErroMsg('Digite seu nome primeiro!');
    if (!meuId) return setErroMsg('Conectando ao servidor, tente novamente em 2 segundos.');
    setErroMsg('');
    salvarPerfil();

    const codigo = String(Math.floor(1000 + Math.random() * 9000));
    const novaSala = {
      hostId: meuId,
      status: 'LOBBY',
      settings: {
        theme: 'Matemática',
        level: 'Fácil',
        count: 10,
        answerTime: 15
      },
      currentQuestion: 0,
      roundState: 'OPEN',
      questionStartedAt: null,
      wrongAttempts: {},
      usedQuestions: [],
      lastResult: null,
      players: {
        [meuId]: { name: nome.trim(), avatar, score: 0 }
      }
    };

    await set(ref(db, `rooms/${codigo}`), novaSala);
    setCodigoSala(codigo);
  };

  const entrarNaSala = async () => {
    if (!nome.trim()) return setErroMsg('Digite seu nome primeiro!');
    const codigo = codigoInput.trim();
    if (codigo.length !== 4) return setErroMsg('Digite o código de 4 números da sala!');
    if (!meuId) return setErroMsg('Conectando ao servidor, aguarde...');
    setErroMsg('');
    salvarPerfil();

    const snap = await get(ref(db, `rooms/${codigo}`));
    if (!snap.exists()) return setErroMsg('Sala não encontrada! Confira os 4 números.');

    const dados = snap.val();
    const pontuacaoAtual = dados.players?.[meuId]?.score || 0;

    await update(ref(db, `rooms/${codigo}/players/${meuId}`), {
      name: nome.trim(),
      avatar,
      score: pontuacaoAtual
    });
    setCodigoSala(codigo);
  };

  const atualizarConfig = async (campo, valor) => {
    if (!codigoSala || sala?.hostId !== meuId) return;
    await update(ref(db, `rooms/${codigoSala}/settings`), { [campo]: valor });
  };

  const iniciarPartida = async () => {
    if (!sala || sala.hostId !== meuId) return;
    setCarregandoIA(true);
    setErroMsg('');

    const temaEscolhido = temaCustom.trim() || sala.settings.theme;

    let historicoLocal = [];
    try {
      historicoLocal = JSON.parse(localStorage.getItem('quiz_perguntas_usadas') || '[]');
    } catch (e) {}
    const historicoSala = Array.isArray(sala.usedQuestions) ? sala.usedQuestions : [];
    const perguntasAnteriores = Array.from(new Set([...historicoLocal, ...historicoSala])).slice(-100);

    try {
      const resp = await fetch('/api/gerar-perguntas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tema: temaEscolhido,
          nivel: sala.settings.level,
          quantidade: sala.settings.count,
          perguntasAnteriores
        })
      });

      const data = await resp.json();
      if (!resp.ok || !data.perguntas?.length) {
        throw new Error(data.erro || 'Erro ao gerar perguntas');
      }

      const textosNovos = data.perguntas.map((q) => q.pergunta);
      const historicoAtualizado = Array.from(new Set([...perguntasAnteriores, ...textosNovos])).slice(-120);
      localStorage.setItem('quiz_perguntas_usadas', JSON.stringify(historicoAtualizado));

      const jogadoresZerados = {};
      Object.entries(sala.players || {}).forEach(([id, p]) => {
        jogadoresZerados[id] = { ...p, score: 0 };
      });

      await update(ref(db, `rooms/${codigoSala}`), {
        status: 'PLAYING',
        'settings/theme': temaEscolhido,
        questions: data.perguntas,
        usedQuestions: historicoAtualizado,
        currentQuestion: 0,
        roundState: 'OPEN',
        questionStartedAt: Date.now(),
        wrongAttempts: null,
        lastResult: null,
        players: jogadoresZerados
      });
    } catch (e) {
      setErroMsg('Falha ao criar perguntas com IA. Tente novamente em instantes.');
    } finally {
      setCarregandoIA(false);
    }
  };

  const escolherAlternativa = async (indiceEscolhido) => {
    if (!codigoSala || !meuId || !sala || enviandoClique) return;
    if (sala.wrongAttempts?.[meuId] !== undefined) return;
    if (cliqueAtrasado !== null) return;

    // Caso o celular já tenha recebido que outra pessoa acertou antes, mas o jogador clicou por reflexo logo depois:
    if (sala.roundState === 'FEEDBACK') {
      if (sala.lastResult?.winnerId && sala.lastResult.winnerId !== meuId) {
        setCliqueAtrasado(indiceEscolhido);
        tocarSom('atrasado', somAtivo);
      }
      return;
    }

    if (sala.roundState !== 'OPEN') return;

    setEnviandoClique(true);
    const salaRef = ref(db, `rooms/${codigoSala}`);
    let chegueiDepois = false;

    try {
      await runTransaction(salaRef, (atual) => {
        if (!atual || atual.status !== 'PLAYING') return atual;

        // Se outro jogador já tinha acabado de ganhar no servidor milissegundos antes:
        if (atual.roundState !== 'OPEN') {
          chegueiDepois = true;
          return; // Aborta sem alterar pontos
        }

        if (atual.wrongAttempts && atual.wrongAttempts[meuId] !== undefined) return atual;

        const perguntaAtual = atual.questions?.[atual.currentQuestion];
        if (!perguntaAtual) return atual;

        const jogador = atual.players?.[meuId];
        if (!jogador) return atual;

        const acertou = indiceEscolhido === perguntaAtual.corretaIndex;

        if (acertou) {
          jogador.score = (jogador.score || 0) + 10;
          atual.roundState = 'FEEDBACK';
          atual.lastResult = {
            reason: 'CORRECT',
            winnerId: meuId,
            winnerName: jogador.name || 'Jogador',
            winnerAvatar: jogador.avatar || '🎮',
            selectedIndex: indiceEscolhido
          };
        } else {
          jogador.score = (jogador.score || 0) - 5;
          if (!atual.wrongAttempts) atual.wrongAttempts = {};
          atual.wrongAttempts[meuId] = indiceEscolhido;

          const totalJogadores = Object.keys(atual.players || {}).length;
          const totalErraram = Object.keys(atual.wrongAttempts).length;

          if (totalErraram >= totalJogadores) {
            atual.roundState = 'FEEDBACK';
            atual.lastResult = {
              reason: 'ALL_WRONG'
            };
          }
        }
        return atual;
      });

      if (chegueiDepois) {
        setCliqueAtrasado(indiceEscolhido);
        tocarSom('atrasado', somAtivo);
      }
    } finally {
      setEnviandoClique(false);
    }
  };

  const encerrarPorTempoEsgotado = async () => {
    if (!codigoSala) return;
    const salaRef = ref(db, `rooms/${codigoSala}`);
    await runTransaction(salaRef, (atual) => {
      if (!atual || atual.status !== 'PLAYING' || atual.roundState !== 'OPEN') return atual;
      atual.roundState = 'FEEDBACK';
      atual.lastResult = {
        reason: 'TIMEOUT'
      };
      return atual;
    });
  };

  const voltarAoLobby = async () => {
    if (sala?.hostId !== meuId) return;
    await update(ref(db, `rooms/${codigoSala}`), {
      status: 'LOBBY',
      roundState: 'OPEN',
      wrongAttempts: null,
      lastResult: null
    });
  };

  const sairDaSala = () => {
    setCodigoSala('');
    setSala(null);
  };

  // ================= TELA 1: ENTRADA =================
  if (!codigoSala || !sala) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-indigo-950 via-purple-950 to-slate-950 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white/10 backdrop-blur-md border border-white/15 rounded-3xl p-6 shadow-2xl">
          <div className="text-center mb-6">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-amber-400 text-slate-950 shadow-lg shadow-amber-400/40 mb-3">
              <Zap size={34} />
            </div>
            <h1 className="text-3xl font-black tracking-tight text-white">Quiz Dedo Rápido!</h1>
            <p className="text-indigo-200 text-sm mt-1">Quem tocar na resposta certa primeiro ganha!</p>
          </div>

          {erroMsg && (
            <div className="mb-4 p-3 rounded-xl bg-red-500/20 border border-red-400 text-red-100 text-sm text-center">
              {erroMsg}
            </div>
          )}

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-indigo-200 mb-1">Seu Apelido</label>
              <input
                type="text"
                maxLength={14}
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                placeholder="Ex: Felipe, Lorenzzo, Paola..."
                className="w-full px-4 py-3 rounded-xl bg-white/10 border border-white/20 text-white placeholder-indigo-300/60 focus:outline-none focus:border-amber-400 text-lg font-semibold"
              />
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-indigo-200 mb-2">Escolha seu Personagem</label>
              <div className="grid grid-cols-6 gap-2 max-h-44 overflow-y-auto pr-1">
                {AVATARES.map((item) => (
                  <button
                    key={item}
                    onClick={() => setAvatar(item)}
                    className={`text-2xl py-2 rounded-xl transition ${
                      avatar === item ? 'bg-amber-400 scale-105 shadow-lg' : 'bg-white/10 hover:bg-white/20'
                    }`}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>

            <button
              onClick={criarSala}
              className="w-full py-4 rounded-2xl bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 font-black text-lg shadow-lg active:scale-95 transition"
            >
              Criar Sala (Organizador)
            </button>

            <div className="relative flex py-1 items-center">
              <div className="flex-grow border-t border-white/15"></div>
              <span className="mx-3 text-xs text-indigo-300 uppercase">ou entrar com código</span>
              <div className="flex-grow border-t border-white/15"></div>
            </div>

            <div className="flex gap-2">
              <input
                type="tel"
                maxLength={4}
                value={codigoInput}
                onChange={(e) => setCodigoInput(e.target.value.replace(/\D/g, ''))}
                placeholder="0000"
                className="w-32 text-center tracking-widest text-xl font-black px-3 py-3 rounded-xl bg-white/10 border border-white/20 text-white"
              />
              <button
                onClick={entrarNaSala}
                className="flex-1 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 font-bold text-white shadow active:scale-95 transition"
              >
                Entrar na Sala
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const souHost = sala.hostId === meuId;
  const listaJogadores = Object.entries(sala.players || {}).map(([id, p]) => ({ id, ...p }));

  // ================= TELA 2: LOBBY DA SALA =================
  if (sala.status === 'LOBBY') {
    return (
      <div className="min-h-screen bg-gradient-to-b from-indigo-950 via-purple-950 to-slate-950 p-4 pb-10">
        <div className="max-w-lg mx-auto space-y-4">
          <div className="flex items-center justify-between bg-white/10 rounded-2xl px-4 py-3 border border-white/15">
            <div>
              <span className="text-xs uppercase text-indigo-300 font-bold">Código da Sala</span>
              <div className="text-3xl font-black tracking-widest text-amber-400">{codigoSala}</div>
            </div>
            <button onClick={sairDaSala} className="p-2 rounded-xl bg-white/10 text-indigo-200 hover:bg-white/20">
              <LogOut size={20} />
            </button>
          </div>

          <div className="bg-white/10 rounded-2xl p-4 border border-white/15">
            <div className="flex items-center gap-2 text-sm font-bold text-indigo-200 mb-3">
              <Users size={16} /> Jogadores na Sala ({listaJogadores.length})
            </div>
            <div className="grid grid-cols-2 gap-2">
              {listaJogadores.map((j) => (
                <div key={j.id} className="flex items-center gap-2 bg-white/10 rounded-xl p-2.5">
                  <span className="text-2xl">{j.avatar}</span>
                  <div className="truncate">
                    <div className="font-bold text-sm truncate">{j.name}</div>
                    {j.id === sala.hostId && <span className="text-[10px] text-amber-300 font-bold">ORGANIZADOR</span>}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {erroMsg && (
            <div className="p-3 rounded-xl bg-red-500/20 border border-red-400 text-red-100 text-sm text-center">
              {erroMsg}
            </div>
          )}

          {souHost ? (
            <div className="bg-white/10 rounded-2xl p-4 border border-white/15 space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase text-indigo-200 mb-2">Tema das Perguntas</label>
                <div className="grid grid-cols-2 gap-2 mb-2">
                  {TEMAS.map((t) => (
                    <button
                      key={t}
                      onClick={() => { setTemaCustom(''); atualizarConfig('theme', t); }}
                      className={`py-2 px-3 rounded-xl text-sm font-bold text-left transition ${
                        !temaCustom && sala.settings.theme === t
                          ? 'bg-amber-400 text-slate-950'
                          : 'bg-white/10 text-white'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={temaCustom}
                  onChange={(e) => setTemaCustom(e.target.value)}
                  placeholder="Ou digite um tema: ex. Dinossauros, Disney..."
                  className="w-full px-3 py-2.5 rounded-xl bg-white/10 border border-white/20 text-sm text-white placeholder-indigo-300/60"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-indigo-200 mb-2">Nível de Dificuldade</label>
                <div className="grid grid-cols-3 gap-2">
                  {NIVEIS.map((n) => (
                    <button
                      key={n}
                      onClick={() => atualizarConfig('level', n)}
                      className={`py-2.5 rounded-xl text-sm font-bold transition ${
                        sala.settings.level === n ? 'bg-emerald-400 text-slate-950' : 'bg-white/10'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-indigo-200 mb-2">
                  ⏱️ Tempo por Pergunta
                </label>
                <div className="grid grid-cols-5 gap-2">
                  {TEMPOS.map((seg) => (
                    <button
                      key={seg}
                      onClick={() => atualizarConfig('answerTime', seg)}
                      className={`py-2.5 rounded-xl text-sm font-black transition ${
                        (sala.settings.answerTime || 15) === seg ? 'bg-amber-400 text-slate-950' : 'bg-white/10'
                      }`}
                    >
                      {seg}s
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-indigo-200 mb-2">Quantidade de Perguntas</label>
                <div className="grid grid-cols-3 gap-2">
                  {QUANTIDADES.map((q) => (
                    <button
                      key={q}
                      onClick={() => atualizarConfig('count', q)}
                      className={`py-2 rounded-xl text-sm font-bold transition ${
                        sala.settings.count === q ? 'bg-indigo-500 text-white' : 'bg-white/10'
                      }`}
                    >
                      {q} perguntas
                    </button>
                  ))}
                </div>
              </div>

              <button
                onClick={iniciarPartida}
                disabled={carregandoIA}
                className="w-full py-4 rounded-2xl bg-gradient-to-r from-emerald-400 to-teal-500 text-slate-950 font-black text-lg shadow-xl shadow-emerald-500/25 flex items-center justify-center gap-2 active:scale-95 transition disabled:opacity-60"
              >
                <Sparkles size={20} />
                {carregandoIA ? 'IA criando perguntas inéditas...' : 'Começar Jogo!'}
              </button>
            </div>
          ) : (
            <div className="bg-white/10 rounded-2xl p-5 border border-white/15 text-center space-y-2">
              <div className="text-amber-300 font-bold">Aguardando o organizador iniciar...</div>
              <div className="text-sm text-indigo-200">
                📚 Tema: <strong>{sala.settings?.theme}</strong> • 🎯 Nível: <strong>{sala.settings?.level}</strong>
              </div>
              <div className="text-sm text-indigo-200">
                ❓ {sala.settings?.count} perguntas • ⏱️ Tempo: <strong>{sala.settings?.answerTime || 15}s</strong>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ================= TELA 4: PÓDIO FINAL =================
  if (sala.status === 'FINISHED') {
    const ranking = [...listaJogadores].sort((a, b) => (b.score || 0) - (a.score || 0));
    return (
      <div className="min-h-screen bg-gradient-to-b from-indigo-950 via-purple-950 to-slate-950 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white/10 rounded-3xl p-6 border border-white/15 text-center space-y-5">
          <Trophy className="w-16 h-16 text-amber-400 mx-auto" />
          <h2 className="text-3xl font-black">Fim de Jogo!</h2>

          <div className="space-y-2.5 text-left">
            {ranking.map((j, idx) => (
              <div
                key={j.id}
                className={`flex items-center justify-between p-3.5 rounded-2xl ${
                  idx === 0 ? 'bg-amber-400 text-slate-950 font-black' : 'bg-white/10 text-white'
                }`}
              >
                <div className="flex items-center gap-3">
                  <span className="text-xl font-black">{idx + 1}º</span>
                  <span className="text-2xl">{j.avatar}</span>
                  <span>{j.name}</span>
                </div>
                <span className="text-lg font-black">{j.score || 0} pts</span>
              </div>
            ))}
          </div>

          {souHost ? (
            <button
              onClick={voltarAoLobby}
              className="w-full py-4 rounded-2xl bg-amber-400 text-slate-950 font-black text-lg flex items-center justify-center gap-2"
            >
              <RotateCcw size={20} /> Nova Partida (Escolher Tema)
            </button>
          ) : (
            <p className="text-sm text-indigo-200">Aguardando o organizador abrir nova rodada...</p>
          )}
        </div>
      </div>
    );
  }

  // ================= TELA 3: PARTIDA EM ANDAMENTO =================
  const pergunta = sala.questions?.[sala.currentQuestion];
  const minhaEscolhaErrada = sala.wrongAttempts?.[meuId];
  const jaErreiNesta = minhaEscolhaErrada !== undefined;
  const rodadaAberta = sala.roundState === 'OPEN';
  const euFuiOPrimeiro = sala.roundState === 'FEEDBACK' && sala.lastResult?.winnerId === meuId;
  const outroAcertouPrimeiro =
    sala.roundState === 'FEEDBACK' &&
    sala.lastResult?.reason === 'CORRECT' &&
    sala.lastResult?.winnerId !== meuId;

  const tempoTotal = sala.settings?.answerTime || 15;
  const porcentagemTempo = Math.max(0, Math.min(100, (tempoRestante / tempoTotal) * 100));

  return (
    <div className="min-h-screen bg-gradient-to-b from-indigo-950 via-purple-950 to-slate-950 flex flex-col p-4">
      <div className="max-w-lg w-full mx-auto space-y-3">
        {/* Cabeçalho */}
        <div className="flex items-center justify-between text-xs font-bold text-indigo-200">
          <span>
            Pergunta {sala.currentQuestion + 1} de {sala.questions?.length} • {sala.settings?.theme}
          </span>
          <button onClick={() => setSomAtivo(!somAtivo)} className="p-1.5 rounded-lg bg-white/10">
            {somAtivo ? <Volume2 size={16} /> : <VolumeX size={16} />}
          </button>
        </div>

        {/* Placar ao vivo */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          {listaJogadores.map((j) => {
            const errouAtual = sala.wrongAttempts?.[j.id] !== undefined;
            const venceuAtual = sala.roundState === 'FEEDBACK' && sala.lastResult?.winnerId === j.id;
            return (
              <div
                key={j.id}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border transition ${
                  venceuAtual
                    ? 'bg-amber-400 text-slate-950 border-amber-300 scale-105'
                    : errouAtual
                    ? 'bg-rose-950/60 text-rose-300 border-rose-500/40 opacity-75'
                    : 'bg-white/10 border-white/10 text-white'
                }`}
              >
                <span>{j.avatar}</span>
                <span>{j.name}:</span>
                <span className="font-black">{j.score || 0}</span>
                {errouAtual && <span>❌</span>}
              </div>
            );
          })}
        </div>

        {/* Barra de tempo geral da pergunta */}
        {rodadaAberta && (
          <div className="bg-white/10 rounded-2xl p-3 border border-white/15">
            <div className="flex items-center justify-between text-xs sm:text-sm font-bold mb-1.5">
              <span className={jaErreiNesta ? 'text-rose-300' : 'text-amber-300'}>
                {jaErreiNesta
                  ? '❌ Você errou (-5 pts)! Aguardando os outros...'
                  : '⚡ Toque primeiro na alternativa correta!'}
              </span>
              <span className="flex items-center gap-1 text-white font-black">
                <Clock size={15} /> {tempoRestante}s
              </span>
            </div>
            <div className="w-full h-2 bg-white/15 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-200 ${
                  tempoRestante <= 4 ? 'bg-rose-500' : 'bg-amber-400'
                }`}
                style={{ width: `${porcentagemTempo}%` }}
              />
            </div>
          </div>
        )}

        {/* Banner de resultado diferenciado: Verde só para quem acertou primeiro! */}
        {sala.roundState === 'FEEDBACK' && sala.lastResult && (
          <div
            className={`p-3.5 rounded-2xl text-center font-black text-sm sm:text-base shadow-lg ${
              euFuiOPrimeiro
                ? 'bg-emerald-400 text-slate-950'
                : outroAcertouPrimeiro
                ? cliqueAtrasado !== null
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-indigo-600 text-white border border-indigo-400'
                : 'bg-rose-500 text-white'
            }`}
          >
            {euFuiOPrimeiro && (
              <>🏆 VOCÊ ACERTOU PRIMEIRO! +10 pontos 🎉</>
            )}

            {outroAcertouPrimeiro && cliqueAtrasado === pergunta?.corretaIndex && (
              <>
                ⏱️ Quase! Você marcou a certa, mas {sala.lastResult.winnerAvatar} {sala.lastResult.winnerName} clicou antes!
              </>
            )}

            {outroAcertouPrimeiro && cliqueAtrasado !== null && cliqueAtrasado !== pergunta?.corretaIndex && (
              <>
                ⏱️ {sala.lastResult.winnerAvatar} {sala.lastResult.winnerName} já tinha acertado primeiro!
              </>
            )}

            {outroAcertouPrimeiro && cliqueAtrasado === null && (
              <>
                ⚡ {sala.lastResult.winnerAvatar} {sala.lastResult.winnerName} foi mais rápido e levou +10 pontos!
              </>
            )}

            {sala.lastResult.reason === 'ALL_WRONG' && '😅 Todo mundo errou! A resposta certa está destacada em azul:'}
            {sala.lastResult.reason === 'TIMEOUT' && '⏰ Tempo esgotado! A resposta certa está destacada em azul:'}
          </div>
        )}

        {/* Cartão da Pergunta */}
        <div className="bg-white text-slate-900 rounded-3xl p-5 shadow-xl">
          <h2 className="text-lg sm:text-xl font-black leading-snug">{pergunta?.pergunta}</h2>
        </div>

        {/* As 5 Alternativas (A, B, C, D, E) */}
        <div className="grid grid-cols-1 gap-2.5 pt-1">
          {pergunta?.opcoes?.map((opcao, idx) => {
            const letra = ['A', 'B', 'C', 'D', 'E'][idx];
            // Permite que quem ainda não clicou tente clicar mesmo logo após o vencedor (para sentir o feedback de "atrasado")
            const possoClicar =
              !jaErreiNesta &&
              !enviandoClique &&
              cliqueAtrasado === null &&
              (rodadaAberta || outroAcertouPrimeiro);

            let estilo = 'bg-white/10 border-white/20 text-white hover:bg-white/15 active:scale-98';
            let seloDireita = null;

            if (rodadaAberta && jaErreiNesta) {
              if (idx === minhaEscolhaErrada) {
                estilo = 'bg-rose-600 text-white border-rose-400';
                seloDireita = '❌ -5 pts';
              } else {
                estilo = 'bg-white/5 border-white/10 text-white/50';
              }
            }

            if (sala.roundState === 'FEEDBACK') {
              const ehCorreta = idx === pergunta.corretaIndex;

              if (ehCorreta && euFuiOPrimeiro) {
                // VERDE: Exclusivo para quem acertou primeiro!
                estilo = 'bg-emerald-500 text-slate-950 border-emerald-300 shadow-lg scale-[1.01]';
                seloDireita = '🏆 1º (+10)';
              } else if (ehCorreta && cliqueAtrasado === idx) {
                // LARANJA/ÂMBAR: Acertou a alternativa, mas clicou depois do vencedor!
                estilo = 'bg-amber-500 text-slate-950 border-amber-300 shadow-md';
                seloDireita = '⏱️ Clicou depois!';
              } else if (ehCorreta) {
                // AZUL/ROXO: Mostra qual era a certa para os demais (sem usar verde!)
                estilo = 'bg-indigo-500/80 text-white border-indigo-300';
                seloDireita = outroAcertouPrimeiro
                  ? `${sala.lastResult.winnerAvatar} levou!`
                  : '✔ Resposta certa';
              } else if (idx === cliqueAtrasado) {
                // Clicou atrasado e ainda numa opção errada (não perde pontos pois a rodada já tinha acabado)
                estilo = 'bg-amber-500/30 text-amber-200 border-amber-400/50';
                seloDireita = '⏱️ Atrasado';
              } else if (idx === minhaEscolhaErrada) {
                estilo = 'bg-rose-600/80 text-white border-rose-400';
                seloDireita = '❌ -5 pts';
              } else {
                estilo = 'bg-white/5 border-white/10 text-white/50';
              }
            }

            return (
              <button
                key={idx}
                disabled={!possoClicar}
                onClick={() => possoClicar && escolherAlternativa(idx)}
                className={`w-full p-3.5 rounded-2xl border text-left font-bold flex items-center justify-between gap-3 transition ${estilo}`}
              >
                <div className="flex items-center gap-3">
                  <span className="w-8 h-8 rounded-xl bg-black/25 flex items-center justify-center font-black text-sm shrink-0">
                    {letra}
                  </span>
                  <span className="text-sm sm:text-base leading-snug">{opcao}</span>
                </div>
                {seloDireita && (
                  <span className="text-xs font-black px-2 py-1 rounded-lg bg-black/20 whitespace-nowrap shrink-0">
                    {seloDireita}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
