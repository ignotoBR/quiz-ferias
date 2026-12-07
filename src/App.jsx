import React, { useState, useEffect, useRef } from 'react';
import { ref, set, get, update, onValue, runTransaction } from 'firebase/database';
import { db, conectarJogador } from './firebase';
import { Trophy, Clock, Sparkles, Users, RotateCcw, LogOut, Volume2, VolumeX } from 'lucide-react';

const AVATARES = [
  '🦁', '🐼', '🦊', '🐸', '🦄', '🦖', '🐙', '🚀',
  '🐶', '🐱', '🐭', '🐹', '🐰', '🐻', '🐨', '🐯',
  '🐷', '🐮', '🐵', '🐔', '🐧', '🐦', '🦉', '🐺',
  '🐗', '🐴', '🐝', '🐛', '🦋', '🐢', '🐬', '🦈'
];
const TEMAS = ['Matemática', 'Animais', 'Desenhos e Filmes', 'Ciências', 'Geografia', 'Conhecimentos Gerais'];
const NIVEIS = ['Fácil', 'Médio', 'Difícil'];
const QUANTIDADES = [5, 10, 15];
const TEMPOS = [5, 8, 10, 15, 20];

// Sons divertidos gerados direto pelo navegador (sem precisar de arquivos MP3)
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
    if (tipo === 'buzzer') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(220, agora);
      osc.frequency.exponentialRampToValueAtTime(440, agora + 0.18);
      gain.gain.setValueAtTime(0.25, agora);
      gain.gain.exponentialRampToValueAtTime(0.01, agora + 0.25);
      osc.start(agora);
      osc.stop(agora + 0.25);
    } else if (tipo === 'acerto') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(523.25, agora);
      osc.frequency.setValueAtTime(659.25, agora + 0.1);
      osc.frequency.setValueAtTime(783.99, agora + 0.2);
      gain.gain.setValueAtTime(0.25, agora);
      gain.gain.exponentialRampToValueAtTime(0.01, agora + 0.45);
      osc.start(agora);
      osc.stop(agora + 0.45);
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
  const [tempoRestante, setTempoRestante] = useState(10);
  const [somAtivo, setSomAtivo] = useState(true);
  const ultimoEstadoSom = useRef('');
  const [esperandoConfirmacao, setEsperandoConfirmacao] = useState(false);

  // Login anônimo automático
  useEffect(() => {
    const unsub = conectarJogador((uid) => setMeuId(uid));
    return () => unsub && unsub();
  }, []);

  // Mantém a tela do celular acesa durante o jogo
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

  // Escuta a sala em tempo real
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
      setSala(dados); setEsperandoConfirmacao(false);
    });
    return () => unsub();
  }, [codigoSala]);

  // Efeitos sonoros e vibração quando alguém aperta ou responde
  useEffect(() => {
    if (!sala || sala.status !== 'PLAYING') return;
    const chave = `${sala.currentQuestion}-${sala.roundState}-${sala.buzzedBy}`;
    if (ultimoEstadoSom.current === chave) return;
    ultimoEstadoSom.current = chave;

    if (sala.roundState === 'BUZZED') {
      tocarSom('buzzer', somAtivo);
      if (navigator.vibrate) navigator.vibrate(sala.buzzedBy === meuId ? [120, 50, 120] : 80);
    } else if (sala.roundState === 'FEEDBACK' && sala.lastResult) {
      tocarSom(sala.lastResult.correct ? 'acerto' : 'erro', somAtivo);
    }
  }, [sala, meuId, somAtivo]);

  // Cronômetro regressivo quando alguém aperta o botão vermelho
  useEffect(() => {
    if (!sala || sala.status !== 'PLAYING' || sala.roundState !== 'BUZZED' || !sala.buzzedAt) return;
    const limite = sala.settings?.answerTime || 10;

    const timer = setInterval(() => {
      const passados = (Date.now() - sala.buzzedAt) / 1000;
      const restante = Math.max(0, Math.ceil(limite - passados));
      setTempoRestante(restante);

      // Se o tempo esgotar, quem apertou (ou o organizador como backup) registra tempo esgotado
      if (passados >= limite && (sala.buzzedBy === meuId || sala.hostId === meuId)) {
        clearInterval(timer);
        responderAlternativa(-1);
      }
    }, 200);

    return () => clearInterval(timer);
  }, [sala?.roundState, sala?.buzzedAt, sala?.buzzedBy, codigoSala, meuId]);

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
        answerTime: 10
      },
      currentQuestion: 0,
      roundState: 'OPEN',
      buzzedBy: null,
      buzzedAt: null,
      blockedPlayers: {},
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

    try {
      const resp = await fetch('/api/gerar-perguntas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tema: temaEscolhido,
          nivel: sala.settings.level,
          quantidade: sala.settings.count
        })
      });

      const data = await resp.json();
      if (!resp.ok || !data.perguntas?.length) {
        throw new Error(data.erro || 'Erro ao gerar perguntas');
      }

      // Zera os pontos de todo mundo para a nova partida
      const jogadoresZerados = {};
      Object.entries(sala.players || {}).forEach(([id, p]) => {
        jogadoresZerados[id] = { ...p, score: 0 };
      });

      await update(ref(db, `rooms/${codigoSala}`), {
        status: 'PLAYING',
        'settings/theme': temaEscolhido,
        questions: data.perguntas,
        currentQuestion: 0,
        roundState: 'OPEN',
        buzzedBy: null,
        buzzedAt: null,
        blockedPlayers: null,
        lastResult: null,
        players: jogadoresZerados
      });
    } catch (e) {
      setErroMsg('Falha ao criar perguntas com IA. Verifique se a GEMINI_API_KEY foi salva na Vercel.');
    } finally {
      setCarregandoIA(false);
    }
  };

  const apertarBotaoVermelho = async () => {
    if (!codigoSala || !meuId || esperandoConfirmacao) return;
    setEsperandoConfirmacao(true);

    const salaRef = ref(db, `rooms/${codigoSala}`);

    try {
      await runTransaction(salaRef, (atual) => {
        if (!atual) return atual;
        if (atual.roundState === 'OPEN' && !atual.buzzedBy && !atual.blockedPlayers?.[meuId]) {
          atual.roundState = 'BUZZED';
          atual.buzzedBy = meuId;
          atual.buzzedAt = Date.now();
        }
        return atual;
      });
    } finally {
      setEsperandoConfirmacao(false);
    }
  };

  const responderAlternativa = async (indiceEscolhido) => {
    if (!sala || sala.roundState !== 'BUZZED') return;
    const quemRespondeu = sala.buzzedBy;
    if (!quemRespondeu) return;

    const perguntaAtual = sala.questions[sala.currentQuestion];
    const acertou = indiceEscolhido === perguntaAtual.corretaIndex;
    const jogador = sala.players?.[quemRespondeu];

    const novosBloqueados = { ...(sala.blockedPlayers || {}), [quemRespondeu]: true };
    const totalJogadores = Object.keys(sala.players || {}).length;
    const totalBloqueados = Object.keys(novosBloqueados).length;
    const todosTentaram = totalBloqueados >= totalJogadores;

    const atualizacoes = {
      roundState: 'FEEDBACK',
      buzzedBy: null,
      buzzedAt: null,
      blockedPlayers: novosBloqueados,
      lastResult: {
        playerId: quemRespondeu,
        playerName: jogador?.name || 'Jogador',
        playerAvatar: jogador?.avatar || '🎮',
        selectedIndex: indiceEscolhido,
        correct: acertou,
        revealAnswer: acertou || todosTentaram
      }
    };

    if (acertou) {
      atualizacoes[`players/${quemRespondeu}/score`] = (jogador?.score || 0) + 10;
    } else {
      atualizacoes[`players/${quemRespondeu}/score`] = (jogador?.score || 0) - 5;
    }

    await update(ref(db, `rooms/${codigoSala}`), atualizacoes);

    // Aguarda 2.8 segundos mostrando o resultado para todos e avança ou abre rebote
    setTimeout(async () => {
      const snap = await get(ref(db, `rooms/${codigoSala}`));
      if (!snap.exists()) return;
      const estadoAtual = snap.val();
      if (estadoAtual.roundState !== 'FEEDBACK') return;

      if (acertou || todosTentaram) {
        const proxima = estadoAtual.currentQuestion + 1;
        if (proxima >= estadoAtual.questions.length) {
          await update(ref(db, `rooms/${codigoSala}`), { status: 'FINISHED' });
        } else {
          await update(ref(db, `rooms/${codigoSala}`), {
            currentQuestion: proxima,
            roundState: 'OPEN',
            buzzedBy: null,
            buzzedAt: null,
            blockedPlayers: null,
            lastResult: null
          });
        }
      } else {
        // Rebote para os outros jogadores!
        await update(ref(db, `rooms/${codigoSala}`), {
          roundState: 'OPEN',
          buzzedBy: null,
          buzzedAt: null,
          lastResult: null
        });
      }
    }, 2800);
  };

  const voltarAoLobby = async () => {
    if (sala?.hostId !== meuId) return;
    await update(ref(db, `rooms/${codigoSala}`), {
      status: 'LOBBY',
      roundState: 'OPEN',
      buzzedBy: null,
      blockedPlayers: null,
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
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-red-500 shadow-lg shadow-red-500/40 mb-3 text-3xl">
              🔴
            </div>
            <h1 className="text-3xl font-black tracking-tight text-white">Quiz Botão Vermelho!</h1>
            <p className="text-indigo-200 text-sm mt-1">Quem sabe aperta primeiro!</p>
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
                placeholder="Ex: Papai, Sofia, Lucas..."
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
                    className={`text-2xl py-2.5 rounded-xl transition ${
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

          {/* Jogadores conectados */}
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

          {/* Configurações (editáveis pelo Organizador, visíveis ao vivo para os demais) */}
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
                  ⏱️ Tempo para Responder (após apertar o botão)
                </label>
                <div className="grid grid-cols-5 gap-2">
                  {TEMPOS.map((seg) => (
                    <button
                      key={seg}
                      onClick={() => atualizarConfig('answerTime', seg)}
                      className={`py-2.5 rounded-xl text-sm font-black transition ${
                        (sala.settings.answerTime || 10) === seg ? 'bg-amber-400 text-slate-950' : 'bg-white/10'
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
                className="w-full py-4 rounded-2xl bg-gradient-to-r from-red-500 to-rose-600 font-black text-lg shadow-xl shadow-red-600/30 flex items-center justify-center gap-2 active:scale-95 transition disabled:opacity-60"
              >
                <Sparkles size={20} />
                {carregandoIA ? 'IA criando perguntas...' : 'Começar Jogo!'}
              </button>
            </div>
          ) : (
            <div className="bg-white/10 rounded-2xl p-5 border border-white/15 text-center space-y-2">
              <div className="text-amber-300 font-bold">Aguardando o organizador iniciar...</div>
              <div className="text-sm text-indigo-200">
                📚 Tema: <strong>{sala.settings?.theme}</strong> • 🎯 Nível: <strong>{sala.settings?.level}</strong>
              </div>
              <div className="text-sm text-indigo-200">
                ❓ {sala.settings?.count} perguntas • ⏱️ Tempo de resposta: <strong>{sala.settings?.answerTime || 10}s</strong>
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
  const euApertei = !esperandoConfirmacao && sala.roundState === 'BUZZED' && sala.buzzedBy === meuId;
  const outroAperteiAntes = sala.roundState === 'BUZZED' && sala.buzzedBy && sala.buzzedBy !== meuId;
  const estouBloqueado = Boolean(sala.blockedPlayers?.[meuId]);
  const jogadorRespondendo = sala.buzzedBy ? sala.players?.[sala.buzzedBy] : null;
  const tempoTotal = sala.settings?.answerTime || 10;
  const porcentagemTempo = Math.max(0, Math.min(100, (tempoRestante / tempoTotal) * 100));

  return (
    <div className="min-h-screen bg-gradient-to-b from-indigo-950 via-purple-950 to-slate-950 flex flex-col justify-between p-4">
      {/* Placar no topo */}
      <div className="max-w-lg w-full mx-auto space-y-3">
        <div className="flex items-center justify-between text-xs font-bold text-indigo-200">
          <span>
            Pergunta {sala.currentQuestion + 1} de {sala.questions?.length} • {sala.settings?.theme}
          </span>
          <button onClick={() => setSomAtivo(!somAtivo)} className="p-1.5 rounded-lg bg-white/10">
            {somAtivo ? <Volume2 size={16} /> : <VolumeX size={16} />}
          </button>
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1">
          {listaJogadores.map((j) => (
            <div
              key={j.id}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border ${
                sala.buzzedBy === j.id
                  ? 'bg-amber-400 text-slate-950 border-amber-300 animate-pulse'
                  : 'bg-white/10 border-white/10'
              }`}
            >
              <span>{j.avatar}</span>
              <span>{j.name}:</span>
              <span className="font-black">{j.score || 0}</span>
            </div>
          ))}
        </div>

        {/* Cartão da Pergunta (some apenas para quem clicou no botão vermelho durante sua vez de responder) */}
        {euApertei ? (
          <div className="bg-white/10 border border-amber-400/40 text-amber-200 rounded-3xl p-5 text-center shadow-xl">
            <div className="text-lg font-black">🙈 Pergunta escondida!</div>
            <p className="text-xs text-indigo-200 mt-1">
              Escolha a alternativa certa antes que o tempo acabe!
            </p>
          </div>
        ) : (
          <div className="bg-white text-slate-900 rounded-3xl p-5 shadow-xl">
            <h2 className="text-lg sm:text-xl font-black leading-snug">{pergunta?.pergunta}</h2>
          </div>
        )}

        {/* Barra de tempo quando alguém apertou o botão */}
        {esperandoConfirmacao && sala.roundState === 'OPEN' && (
          <div className="bg-amber-400/20 border border-amber-400 text-amber-200 rounded-2xl p-3 text-center font-black text-sm animate-pulse">
            ⚡ Conferindo quem apertou primeiro...
          </div>
        )}

        {outroAperteiAntes && (
          <div className="bg-white/10 rounded-2xl p-3 border border-amber-400/50">
            <div className="flex items-center justify-between text-sm font-bold mb-1.5">
              <span className="text-amber-300">
                {jogadorRespondendo?.avatar || '🎮'} {jogadorRespondendo?.name || 'Outro jogador'} apertou primeiro! Aguarde...
              </span>
              <span className="flex items-center gap-1 text-white font-black">
                <Clock size={15} /> {tempoRestante}s
              </span>
            </div>
            <div className="w-full h-2.5 bg-white/15 rounded-full overflow-hidden">
              <div
                className="h-full bg-amber-400 transition-all duration-200"
                style={{ width: `${porcentagemTempo}%` }}
              />
            </div>
          </div>
        )}

        {euApertei && (
          <div className="bg-white/10 rounded-2xl p-3 border border-amber-400/50">
            <div className="flex items-center justify-between text-sm font-bold mb-1.5">
              <span className="text-amber-300">
                ⚡ VOCÊ APERTOU PRIMEIRO! Escolha a resposta!
              </span>
              <span className="flex items-center gap-1 text-white font-black">
                <Clock size={15} /> {tempoRestante}s
              </span>
            </div>
            <div className="w-full h-2.5 bg-white/15 rounded-full overflow-hidden">
              <div
                className="h-full bg-amber-400 transition-all duration-200"
                style={{ width: `${porcentagemTempo}%` }}
              />
            </div>
          </div>
        )}

        {/* Aviso de Acertou / Errou para todos os celulares */}
        {sala.roundState === 'FEEDBACK' && sala.lastResult && (
          <div
            className={`p-3.5 rounded-2xl text-center font-black text-base ${
              sala.lastResult.correct ? 'bg-emerald-500 text-slate-950' : 'bg-rose-500 text-white'
            }`}
          >
            {sala.lastResult.playerAvatar} {sala.lastResult.playerName}{' '}
            {sala.lastResult.selectedIndex === -1
              ? 'deixou o tempo acabar! -5 pontos ⏰'
              : sala.lastResult.correct
              ? 'ACERTOU! +10 pontos 🎉'
              : 'ERROU! -5 pontos ❌'}
          </div>
        )}

        {/* As 4 Alternativas (visíveis para todos; clicáveis apenas para quem apertou o botão vermelho) */}
        <div className="grid grid-cols-1 gap-2.5">
          {pergunta?.opcoes?.map((opcao, idx) => {
            const letra = ['A', 'B', 'C', 'D'][idx];
            let estilo = 'bg-white/10 border-white/15 text-white';

            if (euApertei) {
              estilo = 'bg-amber-400 text-slate-950 border-amber-300 shadow-lg active:scale-98 cursor-pointer';
            }

            if (sala.roundState === 'FEEDBACK' && sala.lastResult) {
              if (sala.lastResult.revealAnswer && idx === pergunta.corretaIndex) {
                estilo = 'bg-emerald-500 text-slate-950 border-emerald-300';
              } else if (idx === sala.lastResult.selectedIndex && !sala.lastResult.correct) {
                estilo = 'bg-rose-600 text-white border-rose-400';
              }
            }

            return (
              <button
                key={idx}
                disabled={!euApertei || esperandoConfirmacao}
                onClick={() => euApertei && responderAlternativa(idx)}
                className={`w-full p-3.5 rounded-2xl border text-left font-bold flex items-center gap-3 transition ${estilo}`}
              >
                <span className="w-7 h-7 rounded-lg bg-black/20 flex items-center justify-center font-black text-sm shrink-0">
                  {letra}
                </span>
                <span className="text-sm sm:text-base">{opcao}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* BOTÃO VERMELHO 3D GIGANTE */}
      <div className="max-w-lg w-full mx-auto pt-4 pb-2 flex flex-col items-center">
        {sala.roundState === 'OPEN' && !estouBloqueado && (
          <button
            onClick={apertarBotaoVermelho}
            className="w-44 h-44 rounded-full bg-gradient-to-b from-red-500 to-red-700 border-8 border-red-900 shadow-[0_12px_0_#7f1d1d,0_20px_35px_rgba(239,68,68,0.5)] active:translate-y-2 active:shadow-[0_4px_0_#7f1d1d] flex flex-col items-center justify-center transition"
          >
            <span className="text-2xl font-black tracking-wider text-white drop-shadow">SEI A</span>
            <span className="text-2xl font-black tracking-wider text-white drop-shadow">RESPOSTA!</span>
          </button>
        )}

        {sala.roundState === 'OPEN' && estouBloqueado && (
          <div className="py-6 text-center text-rose-300 font-bold text-sm">
            Você já tentou nesta pergunta! Aguardando o rebote dos outros jogadores...
          </div>
        )}
      </div>
    </div>
  );
}
