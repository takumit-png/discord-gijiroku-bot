import {
    AudioReceiveStream,
    VoiceConnection,
    EndBehaviorType
} from '@discordjs/voice';
import { createWriteStream, WriteStream } from 'fs';
import path from 'path';
import { config } from '../config';
import { TranscriptionService } from './TranscriptionService';
import { AudioUtils } from '../utils/AudioUtils';
import * as prism from 'prism-media';
import { pipeline, PassThrough } from 'stream';

export class RecordingSession {
    private guildId: string;
    private channelId: string;
    private connection: VoiceConnection;
    private title: string;
    private startTime: number;
    private segmentIndex: number = 0;
    private currentSegmentStartTime: number;
    private segmentInterval: NodeJS.Timeout | null = null;

    // Track active streams to cleanup
    private userStreams: Map<string, AudioReceiveStream> = new Map();
    private userDecoders: Map<string, prism.opus.Decoder> = new Map();

    // The current mixer for the segment
    private currentMixer: PassThrough | null = null;
    private currentFileWriter: WriteStream | null = null;
    private currentFilePath: string = '';

    private isStopping: boolean = false;
    private transcriptions: string[] = [];

    constructor(guildId: string, channelId: string, connection: VoiceConnection, title?: string) {
        this.guildId = guildId;
        this.channelId = channelId;
        this.connection = connection;
        this.title = title || '無題の会議';
        this.startTime = Date.now();
        this.currentSegmentStartTime = this.startTime;
    }

    public async start() {
        this.startNewSegment();

        // Set up segment interval
        this.segmentInterval = setInterval(() => {
            this.rotateSegment();
        }, config.recordingSegmentMinutes * 60 * 1000);

        // Listen for new users speaking
        const receiver = this.connection.receiver;

        receiver.speaking.on('start', (userId) => {
            if (this.isStopping) return;
            this.handleUserStart(userId);
        });
    }

    private handleUserStart(userId: string) {
        if (this.userStreams.has(userId)) return;

        const receiver = this.connection.receiver;
        const opusStream = receiver.subscribe(userId, {
            end: {
                behavior: EndBehaviorType.AfterSilence,
                duration: 1000,
            },
        });

        this.userStreams.set(userId, opusStream);

        const decoder = new prism.opus.Decoder({ frameSize: 960, channels: 2, rate: 48000 });
        this.userDecoders.set(userId, decoder);

        // Pipe opus to decoder
        opusStream.pipe(decoder);

        // Pipe decoder (PCM) to current mixer
        // Note: This is a "blind" mix which might have sync issues if we don't pad silence.
        // However, for transcription, slight sync issues are often okay.
        // A better way would be a real-time mixer that handles offsets.
        if (this.currentMixer) {
            decoder.pipe(this.currentMixer, { end: false });
        }

        opusStream.on('end', () => {
            this.userStreams.delete(userId);
            this.userDecoders.delete(userId);
            decoder.destroy();
        });
    }

    private startNewSegment() {
        this.segmentIndex++;
        const fileName = `recording_${this.guildId}_seg${this.segmentIndex}_${Date.now()}.pcm`;
        this.currentFilePath = path.join(config.tempDir, fileName);

        this.currentMixer = new PassThrough();
        this.currentFileWriter = createWriteStream(this.currentFilePath);
        this.currentMixer.pipe(this.currentFileWriter);

        // Re-attach existing decoders to the new mixer
        for (const decoder of this.userDecoders.values()) {
            decoder.pipe(this.currentMixer, { end: false });
        }
    }

    private async rotateSegment() {
        if (this.isStopping) return;

        const oldFilePath = this.currentFilePath;
        const oldMixer = this.currentMixer;
        const oldFileWriter = this.currentFileWriter;

        // Start new segment first
        this.segmentIndex++;
        const fileName = `recording_${this.guildId}_seg${this.segmentIndex}_${Date.now()}.pcm`;
        this.currentFilePath = path.join(config.tempDir, fileName);

        const newMixer = new PassThrough();
        this.currentFileWriter = createWriteStream(this.currentFilePath);
        newMixer.pipe(this.currentFileWriter);

        // Switch all active decoders to the new mixer
        for (const decoder of this.userDecoders.values()) {
            if (oldMixer) decoder.unpipe(oldMixer);
            decoder.pipe(newMixer, { end: false });
        }

        this.currentMixer = newMixer;

        if (oldMixer) oldMixer.end();
        if (oldFileWriter) {
            oldFileWriter.on('finish', () => {
                this.processSegment(oldFilePath);
            });
        }
    }

    private async processSegment(filePath: string) {
        console.log(`Processing segment: ${filePath}`);
        try {
            // Convert PCM to MP3 for Whisper
            const mp3Path = filePath.replace('.pcm', '.mp3');
            await AudioUtils.convertPcmToMp3(filePath, mp3Path);

            const text = await TranscriptionService.transcribe(mp3Path);
            if (text) {
                this.transcriptions.push(text);
            }

            // Cleanup files
            AudioUtils.safeDelete(filePath);
            AudioUtils.safeDelete(mp3Path);
        } catch (error) {
            console.error(`Error processing segment ${filePath}:`, error);
        }
    }

    public async stop(): Promise<{ transcriptions: string[], title: string }> {
        this.isStopping = true;
        if (this.segmentInterval) clearInterval(this.segmentInterval);

        // Finalize current segment
        const lastFilePath = this.currentFilePath;
        if (this.currentMixer) this.currentMixer.end();

        // Wait for the last file to be written
        await new Promise((resolve) => {
            if (this.currentFileWriter) {
                this.currentFileWriter.on('finish', resolve);
            } else {
                resolve(null);
            }
        });

        await this.processSegment(lastFilePath);

        this.connection.destroy();

        return {
            transcriptions: this.transcriptions,
            title: this.title
        };
    }
}

export class RecordingService {
    private static sessions: Map<string, RecordingSession> = new Map();

    public static async startSession(guildId: string, channelId: string, connection: VoiceConnection, title?: string) {
        const session = new RecordingSession(guildId, channelId, connection, title);
        this.sessions.set(guildId, session);
        await session.start();
        return session;
    }

    public static getSession(guildId: string) {
        return this.sessions.get(guildId);
    }

    public static async stopSession(guildId: string) {
        const session = this.sessions.get(guildId);
        if (!session) return null;

        const result = await session.stop();
        this.sessions.delete(guildId);
        return result;
    }
}
