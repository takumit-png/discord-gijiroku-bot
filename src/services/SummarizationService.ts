import OpenAI from 'openai';
import { config } from '../config';

const openai = new OpenAI({
    apiKey: config.openaiApiKey,
});

export class SummarizationService {
    public static async generateSummary(transcriptions: string[], providedTitle: string): Promise<string> {
        const fullText = transcriptions.join('\n');
        if (!fullText.trim()) return '（録音された会話がありませんでした）';

        const prompt = `
以下のDiscordボイスチャンネルでの会話録音のテキストから、構造化された議事録を生成してください。
言語は日本語で、以下の3つの項目を必ず含めてください：
1. アジェンダ (概要)
2. 会議の流れ (主要なトピックの時系列または内容別まとめ)
3. 決定事項

会話テキスト:
${fullText}
`;

        try {
            const response = await openai.chat.completions.create({
                model: 'gpt-4o',
                messages: [
                    { role: 'system', content: 'あなたは優秀な議事録作成アシスタントです。' },
                    { role: 'user', content: prompt }
                ],
                temperature: 0.7,
            });

            return response.choices[0].message.content || '要約の生成に失敗しました。';
        } catch (error) {
            console.error('Summarization error:', error);
            throw error;
        }
    }

    public static async generateTitle(firstSegmentText: string): Promise<string> {
        if (!firstSegmentText.trim()) return '無題の会議';

        const prompt = `
以下の会話の冒頭部分から、この会議にふさわしい短いタイトルを1つだけ生成してください。
タイトルのみを出力してください。

会話冒頭:
${firstSegmentText.substring(0, 1000)}
`;

        try {
            const response = await openai.chat.completions.create({
                model: 'gpt-4o',
                messages: [
                    { role: 'user', content: prompt }
                ],
                max_tokens: 50,
            });

            return response.choices[0].message.content?.trim() || '無題の会議';
        } catch (error) {
            console.error('Title generation error:', error);
            return '無題の会議';
        }
    }
}
