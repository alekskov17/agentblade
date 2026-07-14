import { Controller, Delete, Get, Param, Post, Req, Res } from '@nestjs/common';
import { Public } from '../auth/public.decorator';
import { McpAdapterRuntimeService } from './mcp-adapter-runtime.service';

@Public()
@Controller('mcp-adapters')
export class McpAdapterRuntimeController {
  constructor(private readonly runtimeService: McpAdapterRuntimeService) {}

  @Post(':id/runtime')
  async handleRuntimePost(
    @Param('id') id: string,
    @Req() req: any,
    @Res() res: any,
  ) {
    const session = await this.runtimeService.createTransportSession(id);
    const closeSession = () => {
      void session.transport.close();
      void session.server.close();
    };

    res.on('close', closeSession);

    try {
      await session.transport.handleRequest(req, res, req.body);
    } catch (error) {
      closeSession();
      throw error;
    }
  }

  @Get(':id/runtime')
  handleRuntimeGet(@Res() res: any) {
    res.status(405).json({
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'Method not allowed.',
      },
      id: null,
    });
  }

  @Delete(':id/runtime')
  handleRuntimeDelete(@Res() res: any) {
    res.status(405).json({
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'Method not allowed.',
      },
      id: null,
    });
  }
}
