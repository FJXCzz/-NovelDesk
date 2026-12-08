"""返回可勾选业务工具的目录。"""

from fastapi import APIRouter
from pydantic import BaseModel

from ...core.tools.registry import list_tools

router = APIRouter(prefix="/tools", tags=["工具"])


class ToolSummary(BaseModel):
    name: str
    description: str


@router.get("", summary="列出业务工具", response_description="可在新会话中选择的工具。")
async def get_tools() -> list[ToolSummary]:
    return [
        ToolSummary(name=tool.name, description=tool.description)
        for tool in list_tools()
    ]
