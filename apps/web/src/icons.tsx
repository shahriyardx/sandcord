// Filled icons, as Discord has. The names are those of lucide, which the admin pages use.
import * as P from "@phosphor-icons/react";
import type { ComponentType } from "react";

const make =
  (Icon: ComponentType<P.IconProps>, weight: P.IconWeight = "fill") =>
  ({ size = 20, strokeWidth: _, ...props }: P.IconProps & { strokeWidth?: number }) => (
    <Icon size={size} weight={weight} {...props} />
  );
export const ArrowDown = make(P.ArrowDownIcon, "bold"),
  ArrowUp = make(P.ArrowUpIcon, "bold"),
  AtSign = make(P.AtIcon, "bold"),
  AudioLines = make(P.WaveformIcon),
  BarChart3 = make(P.ChartBarIcon),
  Bell = make(P.BellIcon),
  EyeOff = make(P.EyeSlashIcon),
  Gamepad = make(P.GameControllerIcon),
  Swap = make(P.UserSwitchIcon),
  Clock = make(P.ClockIcon),
  BellOff = make(P.BellSlashIcon),
  CalendarDays = make(P.CalendarDotsIcon),
  Check = make(P.CheckIcon, "bold"),
  ChevronDown = make(P.CaretDownIcon, "bold"),
  ChevronRight = make(P.CaretRightIcon, "bold"),
  CodeXml = make(P.CodeIcon, "bold"),
  CornerUpLeft = make(P.ArrowBendUpLeftIcon),
  Ear = make(P.EarIcon),
  ExternalLink = make(P.ArrowSquareOutIcon, "bold"),
  Eye = make(P.EyeIcon),
  File = make(P.FileIcon),
  FolderPlus = make(P.FolderPlusIcon),
  Forward = make(P.ArrowBendUpRightIcon),
  Hand = make(P.HandIcon),
  Hash = make(P.HashIcon, "bold"),
  HeadphoneOff = make(P.SpeakerSlashIcon),
  Headphones = make(P.HeadphonesIcon),
  IdCard = make(P.IdentificationCardIcon),
  Link2 = make(P.LinkSimpleIcon, "bold"),
  LoaderCircle = make(P.CircleNotchIcon, "bold"),
  Lock = make(P.LockSimpleIcon),
  LogOut = make(P.SignOutIcon),
  MapPin = make(P.MapPinIcon),
  Megaphone = make(P.MegaphoneSimpleIcon),
  MessageCircle = make(P.ChatCircleIcon),
  MessageSquare = make(P.ChatTeardropTextIcon),
  MessagesSquare = make(P.ChatsCircleIcon),
  Mic = make(P.MicrophoneIcon),
  MicOff = make(P.MicrophoneSlashIcon),
  MoreHorizontal = make(P.DotsThreeIcon, "bold"),
  Music = make(P.MusicNotesIcon),
  Pencil = make(P.PencilSimpleIcon),
  PhoneOff = make(P.PhoneDisconnectIcon),
  Pin = make(P.PushPinIcon),
  Plus = make(P.PlusIcon, "bold"),
  PlusCircle = make(P.PlusCircleIcon),
  Radio = make(P.BroadcastIcon),
  RadioTower = make(P.BroadcastIcon),
  Reply = make(P.ArrowBendUpLeftIcon),
  Search = make(P.MagnifyingGlassIcon, "bold"),
  Settings = make(P.GearSixIcon),
  Shield = make(P.ShieldIcon),
  ShieldAlert = make(P.ShieldWarningIcon),
  ShieldCheck = make(P.ShieldCheckIcon),
  Slash = (p: { size?: number }) => (
    <P.LineVerticalIcon size={p.size ?? 20} weight="bold" style={{ rotate: "25deg" }} />
  ),
  Smile = make(P.SmileyIcon),
  Trash2 = make(P.TrashIcon),
  UserPlus = make(P.UserPlusIcon),
  UserRound = make(P.UserIcon),
  UserCircle = make(P.UserCircleIcon),
  Users = make(P.UsersIcon),
  UsersRound = make(P.UsersThreeIcon),
  Volume2 = make(P.SpeakerHighIcon),
  Wrench = make(P.WrenchIcon),
  X = make(P.XIcon, "bold"),
  Copy = make(P.CopyIcon),
  Sticker = make(P.StickerIcon),
  Soundboard = make(P.MusicNotesIcon),
  Plug = make(P.PlugsConnectedIcon),
  Ban = make(P.ProhibitIcon),
  Clipboard = make(P.ClipboardTextIcon),
  Bot = make(P.RobotIcon),
  Grid = make(P.SquaresFourIcon),
  Wave = make(P.HandWavingIcon),
  Door = make(P.DoorOpenIcon),
  Badge = make(P.IdentificationBadgeIcon),
  Tag = make(P.TagIcon),
  Poll = make(P.ChartBarHorizontalIcon),
  Upload = make(P.UploadSimpleIcon),
  Power = make(P.CrownSimpleIcon),
  Sparkle = make(P.SparkleIcon),
  Megaphone2 = make(P.ConfettiIcon),
  Key = make(P.KeyIcon),
  Sync = make(P.ArrowsClockwiseIcon, "bold"),
  Speaker = make(P.SpeakerHighIcon),
  Info = make(P.InfoIcon);

export const House = make(P.HouseIcon),
  Globe = make(P.GlobeHemisphereWestIcon, "bold");
/** The sign of a boost: a tall stone with six sides. */
export const Gem = ({ size = 20, className }: { size?: number; className?: string }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="currentColor"
    className={className}
    aria-hidden
  >
    <path
      fillRule="evenodd"
      d="M12 1.5 19 6.5v11l-7 5-7-5v-11zM12 4 7 7.5v9l5 3.5 5-3.5v-9zM12 6.8l2.8 2v6.4L12 17.2l-2.8-2V8.800z"
    />
  </svg>
);

const BUBBLE = "M32 8a24 24 0 1 1-10.5 45.6L10.5 56a2 2 0 0 1-2.4-2.5l2.9-10A24 24 0 0 1 32 8z";
const SAND =
  "M8.3 34C17 26 25 27 32 33s16 7 23.8-1A24 24 0 0 1 21.5 53.6L10.5 56a2 2 0 0 1-2.4-2.5l2.9-10A24 24 0 0 1 8.3 34z";
/** Our logo in the color of the text: a chat bubble filled with sand. The same shape is in assets/logo.svg and index.html. */
export const Logo = ({ size = 32 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 64 64" fill="currentColor" aria-hidden>
    <path d={BUBBLE} opacity=".4" />
    <path d={SAND} />
  </svg>
);
