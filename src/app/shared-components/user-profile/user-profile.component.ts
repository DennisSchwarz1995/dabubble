import {
  Component,
  EventEmitter,
  Input,
  Output,
  ViewChild,
} from '@angular/core';
import { AuthService } from '../../services/authentication.service';
import { User } from '../../models/user.class';
import { CommonModule } from '@angular/common';
import { FormsModule, NgModel } from '@angular/forms';
import { ToastService } from '../../services/toast.service';
import { ToastComponent } from '../toast/toast.component';
import {
  Avatar,
  AvatarSelectionService,
} from '../../services/avatar-selection.service';
import {
  Auth,
  sendEmailVerification,
  verifyBeforeUpdateEmail,
} from '@angular/fire/auth';
import { PasswordVisibilityService } from '../../services/password-visibility.service';
import { UserService } from '../../services/user.service';

@Component({
  selector: 'app-user-profile',
  standalone: true,
  imports: [CommonModule, FormsModule, ToastComponent],
  templateUrl: './user-profile.component.html',
  styleUrl: './user-profile.component.scss',
})
export class UserProfileComponent {
  @Input() userId: string | null = null;
  @Input() usedFor: string | null = null;
  @Input() otherUser: User | null = null;
  @Output() closeProfile = new EventEmitter<void>();
  isOwnProfile: boolean = false;
  user: User | null = null;
  isEditing: boolean = false;
  userEditfullName: string = '';
  userEditEmail: string = '';
  avatars: Avatar[] = [];
  selectedAvatar: string = '';
  isAvatarListOpen: boolean = false;
  @ViewChild('userEditEmailInput') userEditEmailInput!: NgModel;
  isEmailVerified: boolean = false;
  isPasswordRequired: boolean = false;
  verificationPassword: string = '';
  pendingSaveChanges: boolean = false;
  isPasswordInvalid: boolean = false;
  emailErrorMessage: string = 'Diese E-Mail ist leider ungültig';
  isEmailInUse: boolean = false;
  isValidEmail: boolean = false;
  isValidName: boolean = true;

  constructor(
    private authService: AuthService,
    private toastService: ToastService,
    private avatarService: AvatarSelectionService,
    public auth: Auth,
    public passwordVisibilityService: PasswordVisibilityService,
    private userService: UserService
  ) {}

  async ngOnInit(): Promise<void> {
    if (this.usedFor === 'otherProfile') {
      this.user = this.otherUser;
    } else if (this.usedFor !== 'otherProfile' && this.userId) {
      this.user = await this.authService.getFullUser();
      let currentUserId = this.authService.getUserId();
      this.isOwnProfile = this.user?.id === currentUserId;
    }
    this.avatars = this.avatarService.getAvatars();
    this.selectedAvatar = this.user?.avatar || this.avatarService.getSelectedAvatar();
    const currentUser = this.auth.currentUser;
    this.isEmailVerified = Boolean(
      currentUser?.emailVerified || currentUser?.isAnonymous
    );

    this.userService.user$.subscribe((user) => {
      if (user && (!this.userId || user.id === this.userId)) {
        this.user = user;
      }
    });
  }

  toggleEdit(): void {
    this.isEditing = !this.isEditing;
    this.selectedAvatar = this.user?.avatar || '';
    this.userEditfullName = '';
    this.userEditEmail = '';
    this.isEmailInUse = false;
    this.isValidEmail = false;
    this.isValidName = true;
  }

  togglePasswordVerification(): void {
    this.isPasswordRequired = !this.isPasswordRequired;
    this.verificationPassword = '';
    this.userEditEmail = '';
  }

  onClose(): void {
    this.closeProfile.emit();
  }

  selectAvatar(avatarImageSource: string): void {
    this.avatarService.setSelectedAvatar(avatarImageSource);
    this.selectedAvatar = avatarImageSource;
  }

  openAvatarList(): void {
    this.isAvatarListOpen = true;
  }

  closeAvatarList(): void {
    this.isAvatarListOpen = false;
  }

  validateEmail(email: string): void {
    if (!email || !email.trim()) {
      this.isValidEmail = false;
      return;
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    this.isValidEmail = !emailRegex.test(email.trim());
  }

  validateFullName(): void {
    const trimmed = this.userEditfullName.trim();
    if (!trimmed) {
      this.isValidName = true;
      return;
    }
    const fullNameParts = trimmed.split(/\s+/);
    this.isValidName = fullNameParts.length >= 2;
  }


  async saveEditingChanges(): Promise<void> {
    try {
      const user = this.auth.currentUser;

      if (!user) {
        throw new Error('Kein Benutzer ist aktuell authentifiziert.');
      }

      const updatedData: Partial<User> = {};

      if (this.userEditfullName && this.userEditfullName.trim()) {
        const [firstName, ...lastNameParts] = this.userEditfullName
          .trim()
          .split(/\s+/);
        updatedData.firstName =
          firstName || user.displayName?.split(' ')[0] || '';
        updatedData.lastName =
          lastNameParts.join(' ') || user.displayName?.split(' ')[1] || '';
      }

      const currentEmail = user.email || this.user?.email || '';
      if (this.userEditEmail && this.userEditEmail.trim() !== currentEmail) {
        if (user.isAnonymous) {
          updatedData.email = this.userEditEmail.trim();
        } else {
          if (!this.verificationPassword && !this.isPasswordRequired) {
            this.isPasswordRequired = true;
            this.pendingSaveChanges = true;
            return;
          }

          await verifyBeforeUpdateEmail(user, this.userEditEmail.trim());

          updatedData.pendingEmail = this.userEditEmail.trim();
          this.toastService.showToast(
            'Bitte überprüfen Sie Ihre neue E-Mail-Adresse. Die Änderung wird wirksam, sobald Sie die E-Mail bestätigen.'
          );
        }
      }

      if (this.selectedAvatar) {
        updatedData.avatar = this.selectedAvatar;
      }

      if (Object.keys(updatedData).length > 0) {
        await this.authService.updateUserData(user.uid, updatedData);
        const mergedUser = new User({ ...(this.user as any), ...updatedData });
        this.user = mergedUser;
        this.userService.setUser(mergedUser);
      }

      this.userEditfullName = '';
      this.userEditEmail = '';
      this.isEditing = false;
    } catch (error) {
      console.error('Fehler bei der Editierung:', error);
      this.toastService.showToast(
        'Fehler beim Speichern der Änderungen: ' + error
      );
    }
  }

  async sendVerificationMail() {
    let user = this.auth.currentUser;
    if (!user) {
      throw new Error('Kein Benutzer ist aktuell authentifiziert.');
    }
    await sendEmailVerification(user);
    this.toastService.showToast('Verifizierungs-E-Mail erfolgreich gesendet.');
    this.onClose();
  }

  togglePassword() {
    this.passwordVisibilityService.togglePasswordInputType();
  }

  async confirmPassword(): Promise<void> {
    try {
      await this.authService.reauthenticateUser(
        this.auth.currentUser?.email || '',
        this.verificationPassword
      );
      this.isPasswordRequired = false;
      await this.saveEditingChanges();

      this.verificationPassword = '';
      this.isPasswordInvalid = false;
      this.userEditEmail = '';
    } catch (error) {
      console.error('Passwortüberprüfung fehlgeschlagen:', error);

      this.isPasswordInvalid = true;
      setTimeout(() => {
        this.isPasswordInvalid = false;
      }, 5000);
      return;
    }
  }

  async isEmailAlreadyUsed(): Promise<boolean> {
    if (!this.userEditEmail || this.userEditEmail.trim() === '') {
      this.isEmailInUse = false;
      return false;
    }

    try {
      let emailUsed = await this.authService.isEmailAlreadyUsed(
        this.userEditEmail
      );
      this.isEmailInUse = emailUsed;
      const currentUser = this.auth.currentUser;
      const currentEmail = currentUser?.email || this.user?.email || '';

      if (emailUsed || this.userEditEmailInput.value == currentEmail) {
        this.emailErrorMessage = 'Diese E-Mail-Adresse wird bereits verwendet.';
      } else {
        this.emailErrorMessage = 'Diese E-Mail ist leider ungültig.';
      }
      return emailUsed;
    } catch (error) {
      console.error('Fehler bei der E-Mail-Überprüfung:', error);
      this.emailErrorMessage = 'Fehler beim Überprüfen der E-Mail-Adresse.';
      this.isEmailInUse = true;
      return true;
    }
  }
}
