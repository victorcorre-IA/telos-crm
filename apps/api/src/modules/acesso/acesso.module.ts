import { Module } from '@nestjs/common';
import { AcessoController } from './acesso.controller.js';
import { FirebaseAuthGuard } from './firebase-auth.guard.js';

@Module({ controllers: [AcessoController], providers: [FirebaseAuthGuard] })
export class AcessoModule {}
