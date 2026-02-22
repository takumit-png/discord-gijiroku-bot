import OpenAI from 'openai';
import { config } from '../config';
import fs from 'fs';

const openai = new OpenAI({
    apiKey: config.openaiApiKey,
});

export class TranscriptionService {
    public static async transcribe(filePath: string): Promise<string> {
        try {
            const response = await openai.audio.transcriptions.create({
                file: fs.createReadStream(filePath),
                model: 'whisper-1',
                language: 'ja',
            });
            return response.text;
        } catch (error) {
            console.error('Transcription error:', error);
            throw error;
        }
    }
}
