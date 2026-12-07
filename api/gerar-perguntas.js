import { GoogleGenAI, Type } from '@google/genai';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ erro: 'Método não permitido' });
  }

  const { tema = 'Conhecimentos Gerais', nivel = 'Fácil', quantidade = 10 } = req.body || {};

  try {
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

    const prompt = `Gere exatamente ${quantidade} perguntas divertidas de múltipla escolha em português do Brasil sobre o tema "${tema}" no nível "${nivel}", adequadas para jogar em família com crianças.
Regras obrigatórias:
- Cada pergunta deve ter exatamente 4 alternativas curtas e claras no campo "opcoes".
- O campo "corretaIndex" deve ser um número inteiro de 0 a 3 indicando qual das 4 opções é a correta.
- Varie a posição da resposta correta entre 0, 1, 2 e 3.`;

    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: prompt,
      config: {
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

    const perguntas = JSON.parse(response.text);
    return res.status(200).json({ perguntas });
  } catch (error) {
    console.error('Erro na IA:', error);
    return res.status(500).json({ erro: 'Não foi possível gerar as perguntas agora.' });
  }
}
