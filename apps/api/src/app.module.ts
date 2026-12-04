import fs from 'node:fs';
import path from 'node:path';
import { Module } from '@nestjs/common';
import { ServeStaticModule } from '@nestjs/serve-static';
import { TtsModule } from './tts/tts.module';

const webDistDir = path.resolve(__dirname, '..', '..', '..', 'apps', 'web', 'dist');
const imports = [
  TtsModule,
  ...(fs.existsSync(webDistDir)
    ? [
        ServeStaticModule.forRoot({
          rootPath: webDistDir,
          exclude: ['/api/{*path}'],
        }),
      ]
    : []),
];

@Module({
  imports,
})
export class AppModule {}
