import {
  SlashCommandBuilder,
  ChatInputCommandInteraction,
  EmbedBuilder,
  AttachmentBuilder,
  MessageFlags,
  PermissionFlagsBits,
} from 'discord.js';
import { sessionStore } from '../services/sessionStore.js';
import { generateQrCodeBuffer } from '../services/qrCodeService.js';
import { waitForPublicUrl } from '../services/tunnel.js';
import { channelStore } from '../services/channelStore.js';
import { config } from '../config.js';

export interface FotoPermissionInput {
  guildId: string | null;
  channelId: string;
  userId: string;
  /** IDs dos cargos de quem executou o comando. */
  roleIds: string[];
  isAdministrator: boolean;
}

export type FotoPermissionResult = { allowed: true } | { allowed: false; message: string };

/**
 * Regra de negócio: o /foto só gera links dentro de um canal particular
 * registrado pelo botão do painel, e apenas para o dono do canal. O cargo
 * ADMIN_ROLE_ID e administradores do servidor também podem usar, para
 * atender no canal de um colaborador. Assim as fotos de clientes nunca são
 * entregues em canais públicos.
 */
export function checkFotoPermission(input: FotoPermissionInput): FotoPermissionResult {
  if (!input.guildId) {
    return { allowed: false, message: 'Este comando só pode ser executado dentro de um servidor.' };
  }

  if (config.guildId && input.guildId !== config.guildId) {
    return { allowed: false, message: 'Este bot não está configurado para este servidor.' };
  }

  const ownerId = channelStore.getOwnerOfChannel(input.channelId);
  if (!ownerId) {
    return {
      allowed: false,
      message:
        '🔒 O `/foto` só funciona dentro do seu canal particular, para proteger as fotos dos clientes.\n' +
        'Use o botão **Criar / Acessar meu Canal Particular** no painel de atendimento.',
    };
  }

  const isOwner = ownerId === input.userId;
  const isAdmin =
    input.isAdministrator || (Boolean(config.adminRoleId) && input.roleIds.includes(config.adminRoleId as string));

  if (!isOwner && !isAdmin) {
    return {
      allowed: false,
      message: '🔒 Este canal particular pertence a outro colaborador. Use o `/foto` no seu próprio canal.',
    };
  }

  return { allowed: true };
}

function memberRoleIds(interaction: ChatInputCommandInteraction): string[] {
  const roles = interaction.member?.roles;
  if (!roles) return [];
  if (Array.isArray(roles)) return roles;
  return Array.from(roles.cache.keys());
}

export const data = new SlashCommandBuilder()
  .setName('foto')
  .setDescription('Gera um QR Code de 24 horas para receber fotos pelo celular (use no seu canal particular)');

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  const user = interaction.user;
  const channelId = interaction.channelId;

  const permission = checkFotoPermission({
    guildId: interaction.guildId,
    channelId,
    userId: user.id,
    roleIds: memberRoleIds(interaction),
    isAdministrator: interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ?? false,
  });

  if (!permission.allowed || !interaction.guildId) {
    await interaction.reply({
      content: permission.allowed ? 'Este comando só pode ser executado dentro de um servidor.' : permission.message,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferReply();

  try {
    // 1. Aguarda uma URL pública válida. Nunca gera links com localhost.
    const baseUrl = await waitForPublicUrl();

    // 2. Cria a sessão somente depois que o link público estiver disponível.
    const session = sessionStore.createSession(channelId, user.id, interaction.guildId);
    const uploadUrl = `${baseUrl}/upload/${session.token}`;
    const qrUploadUrl = `${uploadUrl}?source=qr`;

    // 3. Gera a imagem do QR Code
    const qrBuffer = await generateQrCodeBuffer(qrUploadUrl);
    const qrAttachment = new AttachmentBuilder(qrBuffer, { name: 'qrcode.png' });

    // 4. Monta o Embed explicativo
    const embed = new EmbedBuilder()
      .setColor(0x23A55A)
      .setTitle('📸 QR Code para Envio de Fotos')
      .setDescription(
        `Solicite que o cliente aponte a câmera do celular para o QR Code abaixo ou envie o link direto:\n\n` +
        `🔗 **Link direto:** [Abrir página de envio de fotos](${uploadUrl})\n` +
        `\`${uploadUrl}\``
      )
      .addFields(
        {
          name: '⏳ Validade',
          value: '24 horas (o cliente pode enviar novos lotes de fotos neste mesmo link)',
          inline: true,
        },
        {
          name: '📷 Limite',
          value: 'Até 3 fotos por envio (câmera ou galeria)',
          inline: true,
        },
        {
          name: '📋 Campos',
          value: 'Nome do cliente e Unidade/Loja onde trabalha',
          inline: true,
        }
      )
      .setImage('attachment://qrcode.png')
      .setFooter({
        text: `Solicitado por ${user.displayName || user.username} • As fotos chegarão automaticamente aqui neste chat!`,
      })
      .setTimestamp();

    await interaction.editReply({
      embeds: [embed],
      files: [qrAttachment],
    });
  } catch (err: any) {
    console.error('Erro ao processar /foto:', err);
    await interaction.editReply({
      content: `❌ Ocorreu um erro ao gerar o QR Code: ${err?.message || 'Erro desconhecido'}`,
    });
  }
}
