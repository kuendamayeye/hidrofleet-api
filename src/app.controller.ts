import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from './common/decorators';

@ApiTags('System')
@Controller()
export class AppController {
  @Public()
  @Get()
  root() {
    return {
      name: 'HYDROFLEET API',
      version: '1.0.0',
      status: 'ok',
      dataMode: 'synthetic-demo',
      documentation: '/docs',
      disclaimer:
        'Demonstration prototype. All operational data is synthetic. Proposed and simulated hydrogen stations are not operational infrastructure.',
    };
  }

  @Public()
  @Get('health')
  health() {
    return {
      status: 'ok',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }
}
