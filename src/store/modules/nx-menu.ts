import { defineStore } from "pinia";
import { ref } from "vue";


const useMenuStore = defineStore('menu', () => {
    const menus = ref([])
    const configBackupDialogVisible = ref(false)

    return { menus, configBackupDialogVisible }
})

export default useMenuStore
