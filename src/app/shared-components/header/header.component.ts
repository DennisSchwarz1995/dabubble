import { Component, HostListener, Input, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NavigationEnd, Router, RouterModule } from '@angular/router';
import { Subscription } from 'rxjs';
import { User } from '../../models/user.class';
import { Observable } from 'rxjs';
import {
  Firestore,
  collection,
  collectionData,
  getDocs,
  query,
  where,
  documentId,
} from '@angular/fire/firestore';
import { AuthService } from '../../services/authentication.service';
import { HeaderUserDialogComponent } from './header-user-dialog/header-user-dialog.component';
import { UserProfileComponent } from '../user-profile/user-profile.component';
import { Channel } from './../../models/channel.class';
import { ChannelService } from '../../services/channel.service';
import { ChatService } from '../../services/dm-chat.service';
import { Message } from '../../models/message.class';
import { ThreadService } from '../../services/thread.service';
import { WorkspaceService } from '../../services/workspace.service';
import { UserService } from '../../services/user.service';


@Component({
  selector: 'app-header',
  standalone: true,
  imports: [
    RouterModule,
    CommonModule,
    HeaderUserDialogComponent,
    UserProfileComponent,
    FormsModule,
  ],
  templateUrl: './header.component.html',
  styleUrl: './header.component.scss',
})
export class HeaderComponent implements OnInit {
  @Input() usedFor: string = '';

  showRegistrationLink: boolean = false;
  firestore: Firestore = inject(Firestore);
  allUsers$!: Observable<User[]>;
  users: User[] = [];
  showSearchBar: boolean = false;
  showUserProfile: boolean = false;
  user: User | null = null;
  isUserMenuOpen: boolean = false;
  isUserProfileOpen: boolean = false;
  searching: boolean = false;
  selectedUserId: string | null = null;
  private authSubscription: Subscription | null = null;
  searchTerm = '';
  searchedUsers: User[] = [];
  channels$!: Observable<Channel[]>;
  allChannels: Channel[] = [];
  allUserChannels: Channel[] = [];
  messages$!: Observable<Message[]>;
  allMessages: Message[] = [];
  searchResults: Message[] = [];
  showDropDown: boolean = false;
  isSmallerScreen = window.innerWidth <= 900;
  isWorkspaceActivated = false;
  dms$!: Observable<Message[]>;
  allDirectMessages: Message[] = [];
  userDirectMessages: Message[] = [];
  searchedPrivateMessages: Message[] = [];
  receiverUser: User | null = null;
  threadMessages: Message[] = [];
  threadResults: Message[] = [];
  channelResults: Channel[] = [];

  constructor(
    private router: Router,
    private authService: AuthService,
    private channelService: ChannelService,
    private chatService: ChatService,
    private threadService: ThreadService,
    private workspaceService: WorkspaceService,
    private userService: UserService,
  ) {}

  ngOnInit(): void {
    this.subscribeToWorkspaceService();
    this.updateScreenSize();
    this.getAllChannels();
    this.loadUsers();
    this.loadDirectMessages();

    this.showSearchBar = false;
    this.showUserProfile = false;
    this.showRegistrationLink = false;

    this.updateHeaderOnRoute(this.router.url);
    this.router.events.subscribe((event) => {
      if (event instanceof NavigationEnd) {
        this.updateHeaderOnRoute(event.urlAfterRedirects);
      }
    });

    this.authSubscription = this.authService.getUserStatus().subscribe(
      (user) => {
        const previousUserId = this.user?.id;
        this.user = user;
        if (user?.id && user.id !== 'guest' && user.id !== previousUserId) {
          this.getAllChannelsForCurrentUser();
          this.updateUserDirectMessages();
        }
      },
      (error) => console.error('Fehler beim Überwachen des Auth-Status:', error)
    );

    this.userService.user$.subscribe((user) => {
      if (user) {
        this.user = user;
      }
    });
  }

  subscribeToWorkspaceService() {
    this.workspaceService.workspaceActivated$.subscribe((activated) => {
      this.isWorkspaceActivated = activated;
    });
  }

  @HostListener('window:resize', ['$event'])
  onResize(event: Event): void {
    this.updateScreenSize();
  }

  updateScreenSize() {
    this.isSmallerScreen = window.innerWidth <= 900;
  }

  activateWorkspace() {
    this.workspaceService.activateWorkspace();
  }

  ngOnDestroy(): void {
    if (this.authSubscription) {
      this.authSubscription.unsubscribe();
    }
  }

  setActiveChat(user: User) {
    this.channelService.clearActiveChannel();
    this.threadService.deactivateThread();
    this.chatService.setActiveChat(user);
    this.resetSearch();
  }

  setActiveChannel(channel: Channel) {
    this.channelService.setActiveChannel(channel);
    this.resetSearch();
  }

  searchDevspace() {
    const rawTerm = this.searchTerm?.trim() ?? '';
    if (!rawTerm) {
      this.resetSearch();
      return;
    }

    this.showDropDown = true;
    this.searching = true;

    if (rawTerm.startsWith('#')) {
      this.searchOnlyChannels(rawTerm.slice(1).trim().toLowerCase());
    } else if (rawTerm.startsWith('@')) {
      this.searchOnlyUsers(rawTerm.slice(1).trim().toLowerCase());
    } else {
      const query = rawTerm.toLowerCase();
      this.searchChannels(query);
      this.searchUsers(query);
      this.filterSearchResults(query);
      this.filterThreadResults(query);
      this.filterPrivateMessages(query);
    }
  }

  resetSearch() {
    this.searchResults = [];
    this.searchedUsers = [];
    this.threadResults = [];
    this.channelResults = [];
    this.searchedPrivateMessages = [];
    this.showDropDown = false;
    this.searching = false;
    this.searchTerm = '';
  }

  loadUsers() {
    const excludedNames = ['Guest', 'Welcome-Bot', 'Question-Bot']; 
    const userCollection = collection(this.firestore, 'users');
    this.allUsers$ = collectionData(userCollection, {
      idField: 'id',
    }) as Observable<User[]>;

    this.allUsers$.subscribe((changes) => {
      this.users = changes.filter(user => !excludedNames.includes(user.firstName));
    });
  }


  searchUsers(query: string = this.searchTerm.trim().toLowerCase()) {
    this.searchedUsers = this.users.filter((filterResult) => {
      const fullName = `${filterResult.firstName} ${filterResult.lastName}`
        .trim()
        .toLowerCase();
      return (
        fullName.includes(query) ||
        (filterResult.email ?? '').toLowerCase().includes(query)
      );
    });
  }

  closeUserMenu(){
    setTimeout(()=>{
      this.isUserMenuOpen = false;
    }, 20);
  }

  searchOnlyUsers(trimmedInput: string = this.searchTerm.slice(1).trim().toLowerCase()) {
    this.searchResults = [];
    this.threadResults = [];
    this.channelResults = [];
    this.searchedPrivateMessages = [];

    if (trimmedInput.length > 0) {
      this.searchUsers(trimmedInput);
    } else {
      this.searchedUsers = [...this.users];
    }
  }

  searchChannels(query: string = this.searchTerm.trim().toLowerCase()) {
    this.channelResults = this.allUserChannels.filter((channel) =>
      channel.name.toLowerCase().includes(query)
    );
  }

  searchOnlyChannels(trimmedInput: string = this.searchTerm.slice(1).trim().toLowerCase()) {
    this.searchResults = [];
    this.searchedUsers = [];
    this.threadResults = [];
    this.searchedPrivateMessages = [];

    if (trimmedInput.length > 0) {
      this.channelResults = this.allUserChannels.filter((channel) =>
        channel.name.toLowerCase().includes(trimmedInput)
      );
    } else {
      this.channelResults = [...this.allUserChannels];
    }
  }

  loadDirectMessages() {
    const messagesRef = collection(this.firestore, 'direct-messages');
    this.dms$ = collectionData(messagesRef, {
      idField: 'id',
    }) as Observable<Message[]>;
    this.dms$.subscribe((changes) => {
      this.allDirectMessages = Array.from(
        new Map(
          changes.map((directMessage) => [directMessage.id, directMessage])
        ).values()
      );
      this.updateUserDirectMessages();
    });
  }

  updateUserDirectMessages() {
    const userId = this.user?.id;
    if (!userId || userId === 'guest') {
      this.userDirectMessages = [];
      return;
    }
    this.userDirectMessages = this.allDirectMessages.filter(
      (message) =>
        message.senderId === userId || message.receiverId === userId
    );
    if (this.searching && !this.searchTerm.trim().startsWith('#') && !this.searchTerm.trim().startsWith('@')) {
      this.filterPrivateMessages();
    }
  }

  filterPrivateMessages(query: string = this.searchTerm.trim().toLowerCase()) {
    if (!query) {
      this.searchedPrivateMessages = [];
      return;
    }
    this.searchedPrivateMessages = this.userDirectMessages.filter((message) =>
      (message.messageText ?? '').toLowerCase().includes(query)
    );
  }

  openDirectMessage(senderId: string, receiverId: string) {
    const targetId = senderId === this.user?.id ? receiverId : senderId;
    this.receiverUser =
      targetId === this.user?.id
        ? this.user
        : this.users.find((user) => user.id === targetId) ?? null;
    if (this.receiverUser) {
      this.setActiveChat(this.receiverUser);
    } else {
      this.resetSearch();
    }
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

  async getAllChannelsForCurrentUser() {
    this.getUserChannels();
    await this.fetchMessagesForChannels();
    await this.fetchMessagesForThreads();
    if (this.searching) {
      this.searchDevspace();
    }
  }

  getUserChannels() {
    if (!this.user?.id || this.user.id === 'guest') {
      this.allUserChannels = [];
      return;
    }
    this.allUserChannels = this.allChannels.filter((channel) =>
      channel.userIds?.includes(this.user!.id)
    );
  }

  async fetchMessagesForChannels() {
    const messagesMap = new Map<string, Message>();
    for (const channel of this.allUserChannels) {
      const channelMessagesRef = collection(
        this.firestore,
        `channels/${channel.id}/messages`
      );
      const snapshot = await getDocs(channelMessagesRef);
      const messages = snapshot.docs.map((doc) => ({
        ...(doc.data() as Message),
        id: doc.id,
        channel: channel,
      }));
      messages.forEach((message) => messagesMap.set(message.id, message));
    }
    this.allMessages = Array.from(messagesMap.values());
  }

  filterSearchResults(query: string = this.searchTerm.trim().toLowerCase()) {
    if (!query) {
      this.searchResults = [];
      return;
    }
    this.searchResults = this.allMessages.filter((message) =>
      (message.messageText ?? '').toLowerCase().includes(query)
    );
  }

  async fetchMessagesForThreads() {
    const threadsMap = new Map<string, Message>();
    for (const message of this.allMessages) {
      const refference = collection(
        this.firestore,
        `channels/${message.channel.id}/messages/${message.id}/answers`
      );
     
      const snapshot = await getDocs(refference);
      const answers = snapshot.docs.map((doc) => ({
        ...(doc.data() as Message),
        id: doc.id,
        channel: message.channel,
        referenceMessageId: message.id,
      }));
      answers.forEach((answer) => threadsMap.set(answer.id, answer));
    }
    this.threadMessages = Array.from(threadsMap.values());
  }

  filterThreadResults(query: string = this.searchTerm.trim().toLowerCase()) {
    if (!query) {
      this.threadResults = [];
      return;
    }
    this.threadResults = this.threadMessages.filter((message) =>
      (message.messageText ?? '').toLowerCase().includes(query)
    );
  }
  async openThread(result: any) {
    const messagesRef = collection(
      this.firestore,
      `channels/${result.channel.id}/messages/`
    );

    const snapshot = await getDocs(messagesRef);
    const message = snapshot.docs.find((doc) => doc.id === result.referenceMessageId);

    if (message) {
      const messageData = {
        ...(message.data() as Message),
        id: message.id,
        channel: result.channel,
      };
      this.activateThread(messageData);
    }

  //channels -> channelid -> messages -> messageid
  }

  closeThread(){
    this.threadService.deactivateThread();
  }

  activateThread(message: Message) {
    this.threadService.activateThread(message);
  }

  updateHeaderOnRoute(url: string) {
    if (url.includes('login')) {
      this.showRegistrationLink = true;
    }
    if (url.includes('registration')) {
      this.showRegistrationLink = false;
    }
    if (url.includes('main')) {
      this.showSearchBar = true;
      this.showUserProfile = true;
    }
    if (url.includes('imprint') || url.includes('privacy-policy')) {
      this.showSearchBar = false;
      this.showUserProfile = false;
      this.showRegistrationLink = false;
    }
  }

  getAvatarBaseName(avatarPath: string | undefined): string {
    if (!avatarPath) {
      return './../../../assets/img/avatar_empty.png';
    }
    return avatarPath.replace('_large', '');
  }

  toggleUserMenu() {
    this.isUserMenuOpen = !this.isUserMenuOpen;
  }

  openUserProfile(userId: string) {
    this.selectedUserId = userId;
    this.isUserProfileOpen = true;
  }

  closeUserProfile() {
    this.isUserProfileOpen = false;
    this.selectedUserId = null;
  }

  closeDialogs() {
    this.isUserMenuOpen = false;
    this.isUserProfileOpen = false;
  }
}
