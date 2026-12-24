import { Column, Entity } from 'typeorm';
import { ContainerImageBuildDefinition } from './container-image-build-definition';

@Entity({ name: 'container_image_build_recipes' })
export class ContainerImageBuildRecipe extends ContainerImageBuildDefinition {
  @Column()
  name!: string;
}
