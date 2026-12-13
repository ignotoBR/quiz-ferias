import { GoogleGenAI, Type } from '@google/genai';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ erro: 'Método não permitido' });
  }

  const {
    tema = 'Conhecimentos Gerais',
    nivel = 'Fácil',
    quantidade = 10,
    perguntasAnteriores = []
  } = req.body || {};

  try {
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

    // Limita a lista enviada ao prompt às últimas 80 perguntas para manter a resposta rápida
    const historicoRecente = Array.isArray(perguntasAnteriores)
      ? perguntasAnteriores.slice(-80)
      : [];

    const blocoProibidas = historicoRecente.length > 0
      ? `\nPROIBIDO REPETIR QUALQUER UMA DESTAS PERGUNTAS JÁ USADAS (você pode criar perguntas sobre assuntos parecidos, mas NUNCA a mesma pergunta):\n- ${historicoRecente.join('\n- ')}\n`
      : '';

    const prompt = `Gere exatamente ${quantidade} perguntas divertidas e inéditas de múltipla escolha em português do Brasil sobre o tema "${tema}" no nível "${nivel}", adequadas para jogar em família com crianças.
${blocoProibidas}
Regras obrigatórias:
- Cada pergunta deve ser única nesta lista e diferente das perguntas proibidas acima.
- Cada pergunta deve ter EXATAMENTE 5 alternativas curtas e claras no campo "opcoes".
- O campo "corretaIndex" deve ser um número inteiro de 0 a 4 indicando qual das 5 opções é a correta.
- Varie bastante a posição da resposta correta entre 0, 1, 2, 3 e 4.`;

    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: prompt,
      config: {
        temperature: 0.9,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              pergunta: { type: Type.STRING },
              opcoes: {
                type: Type.ARRAY,
                items: { type: Type.STRING }
              },
              corretaIndex: { type: Type.INTEGER }
            },
            required: ['pergunta', 'opcoes', 'corretaIndex']
          }
        }
      }
    });

    const listaBruta = JSON.parse(response.text);

    // Filtro extra de segurança para barrar perguntas idênticas e garantir 5 opções
    const normalizar = (txt) => (txt || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const jaUsadasSet = new Set(historicoRecente.map(normalizar));
    const perguntasFiltradas = [];

    for (const item of listaBruta) {
      const chave = normalizar(item.pergunta);
      if (
        chave &&
        !jaUsadasSet.has(chave) &&
        Array.isArray(item.opcoes) &&
        item.opcoes.length === 5 &&
        item.corretaIndex >= 0 &&
        item.corretaIndex <= 4
      ) {
        jaUsadasSet.add(chave);
        perguntasFiltradas.push(item);
      }
    }

    const perguntasFinais = perguntasFiltradas.length > 0 ? perguntasFiltradas : listaBruta;
    return res.status(200).json({ perguntas: perguntasFinais });
  } catch (error) {
    console.error('Erro na IA:', error);
    return res.status(500).json({ erro: 'Não foi possível gerar as perguntas agora.' });
  }
}
