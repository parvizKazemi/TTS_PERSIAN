import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { TtsService } from './tts.service';

@Controller('tts')
export class TtsController {
  constructor(private readonly tts: TtsService) {}

  @Get('health')
  health() {
    return this.tts.getHealth();
  }

  @Get('lexicon')
  getLexicon() {
    return this.tts.getLexicon();
  }

  @Put('lexicon')
  saveLexicon(@Body() body: { entries?: Record<string, string> } | Record<string, string>) {
    const entries =
      'entries' in body && body.entries && typeof body.entries === 'object'
        ? body.entries
        : (body as Record<string, string>);
    return this.tts.saveLexicon(entries);
  }

  @Get('prompts')
  listPrompts() {
    return { prompts: this.tts.listPrompts() };
  }

  @Get('prompts/:filename')
  streamPrompt(@Param('filename') filename: string, @Res() res: Response) {
    return res.sendFile(this.tts.resolvePromptPath(filename));
  }

  @Post('prompts')
  @UseInterceptors(FileInterceptor('file'))
  uploadPrompt(
    @UploadedFile() file: Express.Multer.File,
    @Body('name') name: string,
  ) {
    return this.tts.uploadPrompt(file, name);
  }

  @Post('phonemize')
  phonemize(@Body() body: Record<string, unknown>) {
    return this.tts.phonemize(body);
  }

  @Post('synthesize')
  synthesize(@Body() body: Record<string, unknown>) {
    return this.tts.synthesize(body);
  }

  @Get('history')
  history() {
    return { items: this.tts.getHistory() };
  }

  @Get('audio/:filename')
  streamAudio(@Param('filename') filename: string, @Res() res: Response) {
    return res.sendFile(this.tts.resolveAudioPath(filename));
  }

  @Delete('audio/:filename')
  deleteAudio(@Param('filename') filename: string) {
    return this.tts.deleteAudio(filename);
  }
}
