import {
    Client,
    GatewayIntentBits,
    Interaction,
    VoiceState,
    PermissionsBitField,
    ChannelType
} from 'discord.js';
import {
    joinVoiceChannel,
    VoiceConnectionStatus,
    entersState,
    createAudioPlayer,
    createAudioResource,
    AudioPlayerStatus,
} from '@discordjs/voice';
import { config } from './config';
import { registerCommands } from './commands/register';
import { RecordingService } from './services/RecordingService';
import { SummarizationService } from './services/SummarizationService';
import { AudioUtils } from './utils/AudioUtils';
import path from 'path';
import fs from 'fs';
import { Readable } from 'stream';

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildVoiceStates,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
    ],
});

// Ensure temp dir exists
if (!fs.existsSync(config.tempDir)) {
    fs.mkdirSync(config.tempDir);
}

client.once('ready', async () => {
    console.log(`Logged in as ${client.user?.tag}!`);
    await registerCommands();
});

client.on('interactionCreate', async (interaction: Interaction) => {
    if (!interaction.isChatInputCommand()) return;

    const { commandName, guildId, channelId, guild, member } = interaction;
    if (!guildId || !guild) return;

    if (commandName === 'rec-start') {
        const title = interaction.options.getString('title') || undefined;

        // Check if member is in a voice channel
        const voiceState = member instanceof VoiceState ? member : guild.voiceStates.cache.get(member?.user.id || '');
        const voiceChannel = voiceState?.channel;

        if (!voiceChannel || voiceChannel.type !== ChannelType.GuildVoice) {
            await interaction.reply({ content: '録音を開始するにはボイスチャンネルに参加してください。', ephemeral: true });
            return;
        }

        // Check permissions
        if (!voiceChannel.permissionsFor(client.user!)?.has([PermissionsBitField.Flags.Connect, PermissionsBitField.Flags.Speak])) {
            await interaction.reply({ content: 'ボイスチャンネルに参加または発言する権限がありません。', ephemeral: true });
            return;
        }

        await interaction.deferReply();

        try {
            const connection = joinVoiceChannel({
                channelId: voiceChannel.id,
                guildId: guild.id,
                adapterCreator: guild.voiceAdapterCreator,
                selfDeaf: false, // Must be false to receive audio
            });

            await entersState(connection, VoiceConnectionStatus.Ready, 20e3);

            // Start recording
            await RecordingService.startSession(guildId, channelId, connection, title);

            // Keep-alive: Play silence
            // (Simplified: discordjs-voice might handle this, but for F-07 safety)
            const player = createAudioPlayer();
            connection.subscribe(player);
            // We don't necessarily need to play a file, just having a player subscribed 
            // can help keep the connection active in some environments.

            await interaction.editReply(`録音を開始しました：**${title || '（タイトル自動生成予定）'}**\n終了するには \`/rec-stop\` を入力してください。`);
        } catch (error) {
            console.error(error);
            await interaction.editReply(`録音の開始に失敗しました: ${error instanceof Error ? error.message : String(error)}`);
        }

    } else if (commandName === 'rec-stop') {
        await interaction.deferReply();

        try {
            const session = RecordingService.getSession(guildId);
            if (!session) {
                await interaction.editReply('現在このサーバーで録音は行われていません。');
                return;
            }

            await interaction.editReply('録音を終了し、議事録を生成しています。少々お待ちください...（長時間の場合は数分かかります）');

            const result = await RecordingService.stopSession(guildId);
            if (!result) {
                await interaction.editReply('録音データの取得に失敗しました。');
                return;
            }

            const { transcriptions, title: originalTitle } = result;

            // Generate title if needed (F-02)
            let finalTitle = originalTitle;
            if (originalTitle === '無題の会議' && transcriptions.length > 0) {
                finalTitle = await SummarizationService.generateTitle(transcriptions[0]);
            }

            // Generate summary (F-04)
            const summary = await SummarizationService.generateSummary(transcriptions, finalTitle);

            const header = `## 📋 議事録: ${finalTitle}\n\n`;
            const fullContent = header + summary;

            // Message splitting (F-06)
            const parts = AudioUtils.splitMessage(fullContent);

            for (let i = 0; i < parts.length; i++) {
                if (i === 0) {
                    await interaction.editReply(parts[i]);
                } else {
                    await interaction.followUp(parts[i]);
                }
            }

        } catch (error) {
            console.error(error);
            // Detailed error notification (F-05)
            const errorMessage = error instanceof Error ? error.message : String(error);
            await interaction.editReply(`❌ 議事録の作成中にエラーが発生しました：\n\`${errorMessage}\``);
        }
    }
});

client.login(config.discordToken);
