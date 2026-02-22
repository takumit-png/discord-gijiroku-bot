import { REST, Routes, SlashCommandBuilder } from 'discord.js';
import { config } from '../config';

const commands = [
    new SlashCommandBuilder()
        .setName('rec-start')
        .setDescription('録音を開始します。')
        .addStringOption(option =>
            option.setName('title')
                .setDescription('議事録のタイトル（任意）')
                .setRequired(false)
        ),
    new SlashCommandBuilder()
        .setName('rec-stop')
        .setDescription('録音を終了し、議事録を生成します。'),
].map(command => command.toJSON());

export async function registerCommands() {
    const rest = new REST({ version: '10' }).setToken(config.discordToken);

    try {
        console.log('Started refreshing application (/) commands.');

        if (config.guildId) {
            await rest.put(
                Routes.applicationGuildCommands(config.clientId, config.guildId),
                { body: commands },
            );
        } else {
            await rest.put(
                Routes.applicationCommands(config.clientId),
                { body: commands },
            );
        }

        console.log('Successfully reloaded application (/) commands.');
    } catch (error) {
        console.error(error);
    }
}
