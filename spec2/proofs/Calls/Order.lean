import Calls.Delivery
namespace CallStudy
namespace Visit
open Ordered
variable {L R : Type} {n : Nat}

def keys (d : Order L n) := List.ofFn d.label
theorem once (d : Order L n) : (keys d).Nodup := by
  apply List.nodup_iff_eq_of_getElem_eq.mpr
  intro i j h1 h2 he
  unfold keys at h1 h2 he
  simp only [List.getElem_ofFn] at he
  have inj : Function.Injective d.label := Function.LeftInverse.injective d.left
  exact congrArg Fin.val (inj he)
theorem all_keys (d : Order L n) (k : L) : k ∈ keys d :=
  List.mem_ofFn.mpr ⟨d.pos k,d.right k⟩
theorem order_perm (w d : Order L n) : (keys w).Perm (keys d) :=
  (List.perm_ext_iff_of_nodup (once w) (once d)).mpr
    fun k => iff_of_true (all_keys w k) (all_keys d k)

end Visit
end CallStudy
