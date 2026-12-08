"""自定义 Skill 的设置接口。"""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field, PositiveInt, StringConstraints
from sqlalchemy.exc import IntegrityError

from ...storage.settings.repository import SkillRepository

router = APIRouter(prefix="/skills", tags=["Skills"])
type NonBlank = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class SkillInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: NonBlank
    description: NonBlank
    content: Annotated[str, Field(pattern=r"\S")]
    enabled: bool = True


class SkillSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    description: str
    enabled: bool
    created_at: str
    updated_at: str


class SkillDetail(SkillSummary):
    content: str


async def _repository(request: Request) -> SkillRepository:
    return request.app.state.skill_repository


SkillDependency = Annotated[SkillRepository, Depends(_repository)]
_NOT_FOUND = {404: {"description": "找不到 Skill。"}}
_CONFLICT = {409: {"description": "Skill 名称已存在。"}}


@router.get("", summary="列出 Skills", response_description="含启用状态的 Skill 目录。")
async def list_skills(repository: SkillDependency) -> list[SkillSummary]:
    return [SkillSummary.model_validate(row) for row in await repository.list_skills()]


@router.get("/{skill_id}", summary="读取 Skill", responses=_NOT_FOUND)
async def get_skill(skill_id: PositiveInt, repository: SkillDependency) -> SkillDetail:
    row = await repository.get(skill_id)
    if row is None:
        raise HTTPException(404, "找不到 Skill。")
    return SkillDetail.model_validate(row)


@router.post("", summary="创建 Skill", status_code=201, responses=_CONFLICT)
async def create_skill(body: SkillInput, repository: SkillDependency) -> SkillDetail:
    try:
        row = await repository.create(**body.model_dump())
    except IntegrityError as error:
        raise HTTPException(409, "Skill 名称已存在。") from error
    return SkillDetail.model_validate(row)


@router.put("/{skill_id}", summary="保存 Skill", responses={**_NOT_FOUND, **_CONFLICT})
async def update_skill(
    skill_id: PositiveInt, body: SkillInput, repository: SkillDependency
) -> SkillDetail:
    try:
        row = await repository.update(skill_id, **body.model_dump())
    except IntegrityError as error:
        raise HTTPException(409, "Skill 名称已存在。") from error
    if row is None:
        raise HTTPException(404, "找不到 Skill。")
    return SkillDetail.model_validate(row)


@router.delete(
    "/{skill_id}", summary="删除 Skill", status_code=204, responses=_NOT_FOUND
)
async def delete_skill(skill_id: PositiveInt, repository: SkillDependency) -> Response:
    if not await repository.delete(skill_id):
        raise HTTPException(404, "找不到 Skill。")
    return Response(status_code=204)
