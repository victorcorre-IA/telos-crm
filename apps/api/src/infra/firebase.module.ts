import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getDatabase } from 'firebase-admin/database';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

export const FIREBASE_DATABASE = Symbol('FIREBASE_DATABASE');
export const FIRESTORE = Symbol('FIRESTORE');
export const FIREBASE_AUTH = Symbol('FIREBASE_AUTH');
const FIREBASE_APP = Symbol('FIREBASE_APP');

@Global()
@Module({
  providers: [
    {
      provide: FIREBASE_APP,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const projectId = config.getOrThrow<string>('FIREBASE_PROJECT_ID');
        return (
          getApps().find((app) => app.name === projectId) ??
          initializeApp(
            {
              projectId,
              databaseURL: config.getOrThrow<string>('FIREBASE_DATABASE_URL'),
            },
            projectId,
          )
        );
      },
    },
    {
      provide: FIREBASE_DATABASE,
      inject: [FIREBASE_APP],
      useFactory: getDatabase,
    },
    { provide: FIRESTORE, inject: [FIREBASE_APP], useFactory: getFirestore },
    { provide: FIREBASE_AUTH, inject: [FIREBASE_APP], useFactory: getAuth },
  ],
  exports: [FIRESTORE, FIREBASE_AUTH, FIREBASE_DATABASE],
})
export class FirebaseModule {}
