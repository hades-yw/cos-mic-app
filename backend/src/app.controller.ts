import { Controller, Get } from '@nestjs/common';
import { Auth } from './common/auth.js';
import { AppService } from './app.service.js';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Auth('public')
  @Get()
  getHello(): string {
    return this.appService.getHello();
  }
}
