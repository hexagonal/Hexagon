import Calls.Capture
namespace CallStudy
namespace Residual
open Ordered Capture Visit
variable {K : Type} {n : Nat} (d : Order K n) (hole : K → Bool)
abbrev Key := {k : K // hole k = true}
def holes := (keys d).filter hole
def atIndex (i : Fin (holes d hole).length) : Key hole :=
  ⟨(holes d hole).get i, (List.mem_filter.mp (List.get_mem _ i)).2⟩
theorem onto (k : Key hole) : ∃ i, atIndex d hole i = k := by
  have m : k.val ∈ holes d hole := List.mem_filter.mpr ⟨all_keys d k.val,k.property⟩
  obtain ⟨j,hj⟩ := List.mem_iff_get.mp m
  exact ⟨j,Subtype.ext hj⟩
theorem inj : Function.Injective (atIndex d hole) := by
  intro i j h
  have nd : (holes d hole).Nodup := (once d).filter hole
  have eq : (holes d hole)[i.val] = (holes d hole)[j.val] := congrArg Subtype.val h
  exact Fin.ext (List.nodup_iff_eq_of_getElem_eq.mp nd _ _ _ _ eq)

noncomputable def residual : Order (Key hole) (holes d hole).length where
  label := atIndex d hole
  pos k := (onto d hole k).choose
  right k := (onto d hole k).choose_spec
  left _ := inj d hole (onto d hole _).choose_spec

theorem agreement (w : Order K n) (h : (holes w hole).Pairwise (before d)) :
    (keys (residual d hole)).map Subtype.val = holes w hole := by
  have e : holes w hole = holes d hole := (order_iff hole w d).mp h
  rw [e,keys,List.map_ofFn]
  apply List.ext_getElem
  · simp
  · intro i hi hj
    simp only [List.getElem_ofFn,Function.comp_apply]
    rfl

variable (P : K → Type)
abbrev Family (k : Key hole) := P k.val
noncomputable def assign (s : Slots (residual d hole) (Family hole P)) :
    Part hole P true := fun k h =>
  unpack (residual d hole) (P:=Family hole P) s ⟨k,h⟩
noncomputable def collect (a : Part hole P true) :=
  pack (residual d hole) (P:=Family hole P) (fun k => a k.val k.property)
theorem recover (a : Part hole P true) : assign d hole P (collect d hole P a) = a := by
  funext k h; simp only [assign,collect,byName]
theorem rebuild (s : Slots (residual d hole) (Family hole P)) :
    collect d hole P (assign d hole P s) = s := by
  exact bySlot (residual d hole) (P:=Family hole P) s
end Residual
end CallStudy
