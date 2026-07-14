import { Controller, Delete, Get, Post, Req, Res } from '@nestjs/common';
import { Public } from '../auth/public.decorator';
import { RagMcpService } from './rag-mcp.service';

@Public()
@Controller('mcp/system/rag')
export class RagMcpController {
  constructor(private readonly ragMcpService: RagMcpService) {}

  @Post()
  async handlePost(@Req() req: any, @Res() res: any) {
    const session = await this.ragMcpService.createTransportSession();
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

  @Get()
  handleGet(@Res() res: any) {
    res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null });
  }

  @Delete()
  handleDelete(@Res() res: any) {
    res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null });
  }
}
