import { Component, inject } from '@angular/core';
import { ChatHistoryComponent } from '../../../shared-components/chat-history/chat-history.component';
import { ChatInputComponent } from '../../../shared-components/chat-input/chat-input.component';
import { Firestore, collection, collectionData } from '@angular/fire/firestore';
import { Observable } from 'rxjs';
import { Channel } from '../../../models/channel.class';
import { AuthService } from '../../../services/authentication.service';
import { User } from '../../../models/user.class';
import { FormsModule } from '@angular/forms';
import { ReceiverService } from '../../../services/receiver.service';

@Component({
  selector: 'app-default-chat',
  standalone: true,
  imports: [ChatHistoryComponent, ChatInputComponent, FormsModule],
  templateUrl: './default-chat.component.html',
  styleUrl: './default-chat.component.scss',
})
export class DefaultChatComponent {
  inputValue: string = '';
  showChannelDropdown = false;
  showUserDropdown = false;
  displayCustomPlaceholder = true;

  filteredChannels: Channel[] = [];
  filteredUsers: User[] = [];

  currentUser?: User | null;
  channels$!: Observable<Channel[]>;
  allChannels: Channel[] = [];
  allUserChannels: Channel[] = [];
  users$!: Observable<User[]>;
  allUsers: User[] = [];

  displayInvalidReceiverMsg = false;
  receiver: Channel | User | null = null;

  firestore: Firestore = inject(Firestore);

  constructor(
    private authService: AuthService,
    private receiverService: ReceiverService
  ) {}

  async ngOnInit() {
    await this.getCurrentUser();
    this.getAllChannels();
    this.getAllUsers();
    this.subscribeToInvalidReceiverSubject();
    this.subscribeToActiveReceiver();
    this.authService.getUserStatus().subscribe((user) => {
      if (user && user.id !== 'guest') {
        this.currentUser = user;
        this.getAllChannelsForCurrentUser();
      }
    });
  }

  subscribeToInvalidReceiverSubject() {
    this.receiverService.invalidReceiver$.subscribe((isInvalid) => {
      this.displayInvalidReceiverMsg = isInvalid;
    });
  }

  subscribeToActiveReceiver(){
    this.receiverService.activeReceiver$.subscribe((receiver) => {
      if(receiver){
        this.displayCustomPlaceholder = false;
        this.setReceiverLocally(receiver);
      }
    });
  }

  async getCurrentUser() {
    this.currentUser = await this.authService.getFullUser();
  }

  getAllChannels() {
    const userChannelsCollection = collection(this.firestore, 'channels');
    this.channels$ = collectionData(userChannelsCollection, {
      idField: 'id',
    }) as Observable<Channel[]>;

    this.channels$.subscribe((changes) => {
      this.allChannels = Array.from(
        new Map(changes.map((channel) => [channel.id, channel])).values()
      );
      this.getAllChannelsForCurrentUser();
    });
  }

  getAllChannelsForCurrentUser() {
    if(!this.currentUser || !this.currentUser.id){
      return
    }else {
      this.allUserChannels = this.allChannels.filter((channel) =>
        channel.userIds.includes(this.currentUser!.id)
      );
    }
  }

  getAllUsers() {
    const excludedNames = ['Guest', 'Welcome-Bot', 'Question-Bot'];
    const usersCollection = collection(this.firestore, 'users');
    this.users$ = collectionData(usersCollection, {
      idField: 'id',
    }) as Observable<User[]>;

    this.users$.subscribe((changes) => {
      this.allUsers = Array.from(
        new Map(
          changes
            .filter((user) => user.id !== this.currentUser?.id && !excludedNames.includes(user.firstName))
            .map((user) => [user.id, user])
        ).values()
      );
    });
  }


  
  checkInputValue() {
    this.displayInvalidReceiverMsg = false;
    const raw = this.inputValue.trim();

    if (!raw) {
      this.showChannelDropdown = false;
      this.showUserDropdown = false;
      this.receiverService.resetReceiver();
      return;
    }

    if (raw.startsWith('#')) {
      this.showUserDropdown = false;
      this.setFilteredChannels(raw.slice(1).trim().toLowerCase());
    } else if (raw.startsWith('@')) {
      this.showChannelDropdown = false;
      this.setFilteredUsers(raw.slice(1).trim().toLowerCase());
    } else {
      const query = raw.toLowerCase();
      this.filterChannels(query);
      this.filterUsers(query);
    }
  }

  setFilteredChannels(query: string = '') {
    if (query.length > 0) {
      this.filterChannels(query);
    } else {
      this.filteredChannels = [...this.allUserChannels];
      this.showChannelDropdown = this.filteredChannels.length > 0;
    }
  }

  setFilteredUsers(query: string = '') {
    if (query.length > 0) {
      this.filterUsers(query);
    } else {
      this.filteredUsers = [...this.allUsers];
      this.showUserDropdown = this.filteredUsers.length > 0;
    }
  }

  filterChannels(trimmedInput: string) {
    this.filteredChannels = this.allUserChannels.filter((channel) =>
      channel.name.toLowerCase().includes(trimmedInput)
    );
    this.showChannelDropdown = this.filteredChannels.length > 0;
  }

  filterUsers(trimmedInput: string) {
    this.filteredUsers = this.allUsers.filter((user) => {
      const fullName = `${user.firstName} ${user.lastName}`
        .trim()
        .toLowerCase();
      return (
        fullName.includes(trimmedInput) ||
        (user.email ?? '').toLowerCase().includes(trimmedInput)
      );
    });
    this.showUserDropdown = this.filteredUsers.length > 0;
  }

  setReceiver(receiver: Channel | User) {
    if ('creator' in receiver) {
      this.inputValue = '#' + receiver.name;
      this.receiverService.setReceiver(receiver);
      this.showChannelDropdown = false;
      this.showUserDropdown = false;
    } else if ('email' in receiver) {
      this.inputValue = `${receiver.firstName} ${receiver.lastName}`.trim();
      this.receiverService.setReceiver(receiver);
      this.showUserDropdown = false;
      this.showChannelDropdown = false;
    }
  }

  setReceiverLocally(receiver: Channel | User){
    if ('creator' in receiver) {
      this.inputValue = '#' + receiver.name;
    } else if ('email' in receiver) {
      this.inputValue = `${receiver.firstName} ${receiver.lastName}`.trim();
    }
  }

  checkForValidReceiverInput() {
    setTimeout(() => {
      this.showUserDropdown = false;
      this.showChannelDropdown = false;
    }, 200);

    const raw = this.inputValue.trim();
    if (!raw) {
      return;
    }

    if (raw.startsWith('@')) {
      this.checkForValidUserNameInput(raw.slice(1).trim().toLowerCase());
    } else if (raw.startsWith('#')) {
      this.checkForValidChannelInput(raw.slice(1).trim().toLowerCase());
    } else if (this.isEmail(raw)) {
      this.checkForValidUserMailInput();
    } else {
      const normalized = raw.toLowerCase();
      this.checkForValidChannelInput(normalized);
      this.checkForValidUserNameInput(normalized);
    }
  }

  checkForValidUserMailInput() {
    const inputUserMail = this.inputValue.trim().toLowerCase();
    const foundUser = this.allUsers.find(
      (user) => (user.email ?? '').toLowerCase() === inputUserMail
    );

    if (foundUser) {
      this.setReceiver(foundUser);
    } else {
      this.receiverService.resetReceiver();
    }
  }

  isEmail(input: string) {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(input);
  }

  checkForValidUserNameInput(inputUserName: string) {
    if (inputUserName.length > 0) {
      const foundUser = this.allUsers.find(
        (user) =>
          `${user.firstName} ${user.lastName}`.trim().toLowerCase() === inputUserName
      );

      if (foundUser) {
        this.setReceiver(foundUser);
      }
    }
  }

  checkForValidChannelInput(inputChannelName: string) {
    if (inputChannelName.length > 0) {
      const foundChannel = this.allUserChannels.find(
        (channel) => channel.name.toLowerCase() === inputChannelName
      );

      if (foundChannel) {
        this.setReceiver(foundChannel);
      }
    }
  }
}
