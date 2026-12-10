import { Injectable } from '@angular/core';
import {
  Auth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  GoogleAuthProvider,
  signInWithPopup,
  User as FirebaseUser,
  onAuthStateChanged,
  UserCredential,
  sendSignInLinkToEmail,
  EmailAuthProvider,
  reauthenticateWithCredential,
} from '@angular/fire/auth';
import {
  Firestore,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  query,
  collection,
  where,
  getDocs,
  deleteDoc
} from '@angular/fire/firestore';
import { BehaviorSubject } from 'rxjs';
import { User } from '../models/user.class';
import { userData } from '../types/types';

@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private userStatus = new BehaviorSubject<User | null>(null);

  constructor(public auth: Auth, private firestore: Firestore) {
    onAuthStateChanged(this.auth, async (firebaseUser) => {
      if (firebaseUser) {
        const user = await this.getFullUser();
        this.userStatus.next(user || this.getGuestUser());
      } else {
        this.userStatus.next(this.getGuestUser());
      }
    });
  }

  signUp(email: string, password: string): Promise<UserCredential> {
    return createUserWithEmailAndPassword(this.auth, email, password);
  }

  signIn(email: string, password: string): Promise<UserCredential> {
    return signInWithEmailAndPassword(this.auth, email, password);
  }

  isGuestUser(): boolean {
    return Boolean(this.auth.currentUser?.isAnonymous);
  }

  async signOut(): Promise<void> {
    const currentUser = this.auth.currentUser;

    if (currentUser && currentUser.isAnonymous) {
      try {
        const userRef = doc(this.firestore, `users/${currentUser.uid}`);
        await deleteDoc(userRef);
      } catch (error) {
        console.error('Fehler beim Löschen der anonymen Benutzerdaten:', error);
      }
      try {
        await currentUser.delete();
        return;
      } catch (error) {
        console.error('Fehler beim Löschen des anonymen Benutzers:', error);
      }
    }

    if (this.auth.currentUser) {
      await signOut(this.auth);
    }
  }

  signInWithGoogle() {
    const provider = new GoogleAuthProvider();
    return signInWithPopup(this.auth, provider);
  }

  async saveUserData(uid: string, userData: any) {
    const userRef = doc(this.firestore, `users/${uid}`);
    await setDoc(userRef, userData, { merge: true });
    const fullUser = await this.getFullUser();
    if (fullUser) {
      this.userStatus.next(fullUser);
    }
  }

  async updateUserData(uid: string, updatedData: Partial<User>) {
    const userRef = doc(this.firestore, `users/${uid}`);
    await updateDoc(userRef, updatedData);
    const fullUser = await this.getFullUser();
    if (fullUser) {
      this.userStatus.next(fullUser);
    }
  }

  getUserStatus() {
    return this.userStatus.asObservable();
  }

  getUserId(): string | null {
    return this.auth.currentUser?.uid || null;
  }

  async getPendingEmail(userId: string): Promise<string | null> {
    let userDocRef = doc(this.firestore, `users/${userId}`);
    let userDoc = await getDoc(userDocRef);

    if (userDoc.exists()) {
      let userData = userDoc.data();
      return userData['pendingEmail'] || null;
    } else {
      return null;
    }
  }

  async getUserByPendingEmail(email: string): Promise<User | null> {
    const usersCollection = collection(this.firestore, 'users');
    const emailQuery = query(
      usersCollection,
      where('pendingEmail', '==', email)
    );
    const querySnapshot = await getDocs(emailQuery);

    if (!querySnapshot.empty) {
      const userDoc = querySnapshot.docs[0];
      const userData = userDoc.data() as userData;
      return new User({ id: userDoc.id, ...userData });
    }
    return null;
  }

  async getFullUser(): Promise<User | null> {
    const currentUser: FirebaseUser | null = this.auth.currentUser;

    if (!currentUser) {
      return null;
    }

    try {
      const userRef = doc(this.firestore, `users/${currentUser.uid}`);
      const userSnap = await getDoc(userRef);
      const userFirestoreData = userSnap.data() as userData | undefined;

      const isAnonymous = currentUser.isAnonymous;
      const userData: userData = {
        id: currentUser.uid,
        email:
          currentUser.email ||
          userFirestoreData?.email ||
          (isAnonymous ? 'guest@example.com' : ''),
        firstName:
          userFirestoreData?.firstName || (isAnonymous ? 'Guest' : ''),
        lastName: userFirestoreData?.lastName ?? '',
        avatar:
          userFirestoreData?.avatar || 'assets/img/avatar_empty.png',
        isOnline: userFirestoreData?.isOnline ?? isAnonymous,
        pendingEmail: userFirestoreData?.pendingEmail ?? '',
        lastReactions: userFirestoreData?.lastReactions ?? [],
      };

      return new User(userData);
    } catch (error) {
      console.error('Fehler beim Abrufen des Benutzerprofils:', error);
      return this.getGuestUser();
    }
  }

  private getGuestUser(): User {
    return new User({
      id: 'guest',
      firstName: 'Guest',
      lastName: '',
      email: '',
      avatar: 'assets/img/avatar_empty.png',
      isOnline: false,
    });
  }

  async setOnlineStatus(isOnline: boolean): Promise<void> {
    const currentUser: FirebaseUser | null = this.auth.currentUser;

    if (!currentUser) {
      console.warn(
        'Kein Benutzer eingeloggt. Onlinestatus kann nicht gesetzt werden.'
      );
      return;
    }

    try {
      const userRef = doc(this.firestore, `users/${currentUser.uid}`);
      const userSnap = await getDoc(userRef);

      if (userSnap.exists()) {
        await setDoc(
          userRef,
          {
            isOnline: isOnline,
          },
          { merge: true }
        );
      }
    } catch (error) {
      console.error('Fehler beim Setzen des Onlinestatus:', error);
    }
  }

  async reauthenticateUser(email: string, password: string): Promise<void> {
    let user = this.auth.currentUser;

    if (!user) {
      throw new Error('Kein Benutzer ist aktuell authentifiziert.');
    }

    try {
      let credential = EmailAuthProvider.credential(email, password);
      await reauthenticateWithCredential(user, credential);
    } catch (error) {
      console.error('Fehler bei der Re-Authentifizierung:', error);
      throw error;
    }
  }

  async isEmailAlreadyUsed(email: string): Promise<boolean> {
    try {
      const usersCollection = collection(this.firestore, 'users');
      const emailQuery = query(usersCollection, where('email', '==', email));
      const pendingEmailQuery = query(
        usersCollection,
        where('pendingEmail', '==', email)
      );

      let emailSnapshot = await getDocs(emailQuery);
      if (!emailSnapshot.empty) {
        return true;
      }

      let pendingEmailSnapshot = await getDocs(pendingEmailQuery);
      if (!pendingEmailSnapshot.empty) {
        return true;
      }

      return false;
    } catch (error) {
      console.error('Fehler bei der Überprüfung der E-Mail:', error);
      throw error;
    }
  }
}
