import ffmpeg from 'ffmpeg-static';
import { exec } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';

const execAsync = promisify(exec);

export class AudioUtils {
    public static async convertPcmToMp3(pcmPath: string, mp3Path: string): Promise<void> {
        if (!ffmpeg) throw new Error('ffmpeg-static not found');

        // PCM format: 16-bit little-endian, 48000Hz, stereo (based on RecordingService setup)
        const command = `"${ffmpeg}" -f s16le -ar 48000 -ac 2 -i "${pcmPath}" -codec:a libmp3lame -qscale:a 2 "${mp3Path}"`;

        await execAsync(command);
    }

    public static safeDelete(filePath: string) {
        try {
            if (fs.existsSync(filePath)) {
                fs.unlinkSync(filePath);
            }
        } catch (error) {
            console.error(`Failed to delete file ${filePath}:`, error);
        }
    }

    public static splitMessage(text: string, limit: number = 2000): string[] {
        const lines = text.split('\n');
        const chunks: string[] = [];
        let currentChunk = '';

        for (const line of lines) {
            if ((currentChunk + line).length > limit - 10) {
                chunks.push(currentChunk);
                currentChunk = '';
            }
            currentChunk += line + '\n';
        }

        if (currentChunk) {
            chunks.push(currentChunk);
        }

        return chunks;
    }
}
