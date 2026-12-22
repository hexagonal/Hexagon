import Foundations.Defaults.Consequences
namespace Param.Free

def mapR (f : A → B) (x : Run A) := seqR x (fun y => .ret (f y))
end Param.Free
