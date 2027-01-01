import Std
namespace ConstraintStudy
namespace Ceilings
-- One effect bit for a fixed callback assignment. A body combines
-- direct effects with the contracts of the siblings it runs.
variable {K : Type}
def report (env : K → Bool) (own : Bool) (calls : List K) :=
  own || calls.any env

def below (actual contract : K → Bool) := ∀ k, actual k → contract k

theorem safe (actual contract : K → Bool) (h : below actual contract)
    (own : Bool) (calls : List K) :
    report actual own calls → report contract own calls := by
  simp only [report,Bool.or_eq_true,List.any_eq_true]
  rintro (a|⟨k,mem,e⟩)
  · exact .inl a
  · exact .inr ⟨k,mem,h k e⟩

theorem both (a b cap : K → Bool) (ha : below a cap) (hb : below b cap)
    (own : Bool) (calls : List K) (allowed : Bool)
    (valid : report cap own calls → allowed) :
    (report a own calls → allowed) ∧ (report b own calls → allowed) :=
  ⟨fun h => valid (safe a cap ha own calls h),fun h => valid (safe b cap hb own calls h)⟩

theorem strict : report (fun _ : Unit => true) false [()] = true ∧
    report (fun _ : Unit => false) false [()] = false := by decide
end Ceilings
end ConstraintStudy
